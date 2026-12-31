// The blackjack rules. Pure state changes: no clocks, sockets or storage here.
// Every function that can be refused returns a message for the player.
import { PAIRS, PLUS3, SEATS, SIDE_MIN, isBlackjack, pairKind, plus3Kind, points, sideMax, value } from '../public/js/shared.js';

const DECKS = 6;
const MAX_HANDS = 4;

export function randomInt(n) {
  const limit = Math.floor(2 ** 32 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return buf[0] % n;
}

export function freshShoe() {
  const shoe = [];
  for (let d = 0; d < DECKS; d++) for (const s of 'shdc') for (const r of 'A23456789TJQK') shoe.push(r + s);
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
  return shoe;
}

export function newTable(id, info) {
  return {
    id, info, phase: 'idle', round: 0, seats: Array(SEATS).fill(null), dealer: [], hidden: true,
    shoe: [], cut: 0, used: 0, turn: null, events: [], ledger: {}, stats: {},
  };
}

export const seatOf = (st, id) => st.seats.findIndex((s) => s?.id === id);
const event = (st, e, more) => st.events.push({ e, ...more });

// Chips move here first; the ledger is what the bank still has to be told.
function pay(st, seat, amount) {
  if (!amount) return;
  seat.balance += amount;
  if (!seat.bot) st.ledger[seat.id] = (st.ledger[seat.id] ?? 0) + amount;
}

export function sit(st, i, player) {
  if (!Number.isInteger(i) || i < 0 || i >= SEATS) return 'No such seat.';
  if (seatOf(st, player.id) >= 0) return 'You already have a seat.';
  if (st.seats[i]) return 'That seat is taken.';
  st.seats[i] = { id: player.id, name: player.name, bot: !!player.bot, balance: player.balance, bet: 0, pp: 0, tp: 0, ready: false, hands: [], ins: null, idle: 0 };
}

// Leaving mid-hand forfeits nothing early: the hand stands and is settled first.
export function stand_up(st, id) {
  const i = seatOf(st, id);
  if (i < 0) return;
  const seat = st.seats[i];
  if (seat.hands.length) {
    seat.leaving = true;
    return;
  }
  st.seats[i] = null;
}

export function openBets(st) {
  st.phase = 'bet';
  st.turn = null;
  st.dealer = [];
  st.hidden = true;
  for (let i = 0; i < SEATS; i++) {
    const s = st.seats[i];
    if (!s) continue;
    if (s.leaving) st.seats[i] = null;
    else Object.assign(s, { bet: 0, pp: 0, tp: 0, ready: false, hands: [], ins: null });
  }
}

export function bet(st, id, { bet: main, pp = 0, tp = 0, ready }) {
  const s = st.seats[seatOf(st, id)];
  if (!s) return 'Take a seat first.';
  if (st.phase !== 'bet') return 'Bets are closed.';
  const { min, max } = st.info;
  for (const n of [main, pp, tp]) if (!Number.isInteger(n) || n < 0 || n % 5) return 'That is not a valid bet.';
  if (main === 0) {
    if (pp || tp) return 'Side bets need a main bet.';
  } else if (main < min || main > max) return `Bets here are ${min} to ${max}.`;
  for (const n of [pp, tp]) if (n && (n < SIDE_MIN || n > sideMax(st.info))) return `Side bets are ${SIDE_MIN} to ${sideMax(st.info)}.`;
  if (main + pp + tp > s.balance) return 'Not enough chips.';
  Object.assign(s, { bet: main, pp, tp, ready: !!ready && main > 0 });
}

const inPlay = (st) => st.seats.map((s, i) => (s?.hands.length ? i : -1)).filter((i) => i >= 0);

function draw(st) {
  st.used++;
  return st.shoe.pop();
}

function dealTo(st, i, h) {
  const c = draw(st);
  st.seats[i].hands[h].cards.push(c);
  event(st, 'card', { s: i, h, c });
}

function dealDealer(st, hidden) {
  const c = draw(st);
  st.dealer.push(c);
  event(st, 'card', { s: -1, c: hidden ? null : c });
}

export function deal(st) {
  if (st.shoe.length <= st.cut) {
    st.shoe = freshShoe();
    st.cut = 70 + randomInt(20);
    st.used = 0;
    event(st, 'shuffle');
  }
  st.round++;
  event(st, 'nomore');
  for (const s of st.seats) {
    if (!s) continue;
    if (!s.bet) {
      if (!s.bot) s.idle++;
      continue;
    }
    s.idle = 0;
    pay(st, s, -(s.bet + s.pp + s.tp));
    s.hands = [{ cards: [], bet: s.bet }];
  }
  const who = inPlay(st);
  for (const i of who) dealTo(st, i, 0);
  dealDealer(st, false);
  for (const i of who) dealTo(st, i, 0);
  dealDealer(st, true);

  const up = st.dealer[0];
  for (const i of who) {
    const s = st.seats[i];
    for (const [key, kind, table] of [['pp', pairKind(s.hands[0].cards), PAIRS], ['tp', plus3Kind(s.hands[0].cards, up), PLUS3]]) {
      if (!s[key]) continue;
      const won = kind ? s[key] * (table[kind][1] + 1) : 0;
      pay(st, s, won);
      if (won) event(st, 'side', { s: i, key, kind, won });
      else event(st, 'sidelost', { s: i, key });
    }
  }
  if (up[0] === 'A') {
    st.phase = 'insure';
    event(st, 'insure');
    for (const i of who) if (st.seats[i].bot || insurance(st.seats[i]) > st.seats[i].balance) st.seats[i].ins = 0;
    if (!waitingInsurance(st).length) closeInsurance(st);
  } else peek(st);
}

export const insurance = (s) => Math.floor(s.bet / 2);
export const waitingInsurance = (st) => (st.phase === 'insure' ? inPlay(st).filter((i) => st.seats[i].ins === null) : []);

export function insure(st, id, yes) {
  const s = st.seats[seatOf(st, id)];
  if (st.phase !== 'insure' || !s?.hands.length || s.ins !== null) return 'Insurance is closed.';
  const cost = yes ? insurance(s) : 0;
  if (cost > s.balance) return 'Not enough chips.';
  pay(st, s, -cost);
  s.ins = cost;
  if (!waitingInsurance(st).length) closeInsurance(st);
}

export function closeInsurance(st) {
  if (st.phase !== 'insure') return;
  for (const i of inPlay(st)) st.seats[i].ins ??= 0;
  peek(st);
}

function peek(st) {
  st.phase = 'play';
  if (points(st.dealer[0]) >= 10) {
    const bj = value(st.dealer).total === 21;
    event(st, 'peek', { bj });
    if (bj) return settle(st);
  }
  st.turn = null;
  advance(st);
}

// Move to the next hand that still has a decision, or to the dealer.
function advance(st) {
  for (const i of inPlay(st)) {
    const { hands } = st.seats[i];
    for (let h = 0; h < hands.length; h++) {
      const hand = hands[h];
      if (hand.done) continue;
      if (hand.cards.length === 1) {
        dealTo(st, i, h);
        if (hand.cards[0][0] === 'A') hand.done = true; // split aces get one card each
      }
      if (value(hand.cards).total >= 21) hand.done = true;
      if (hand.done) continue;
      st.turn = { s: i, h };
      return;
    }
  }
  st.turn = null;
  settle(st);
}

export function options(st) {
  if (!st.turn || st.phase !== 'play') return null;
  const s = st.seats[st.turn.s];
  const hand = s.hands[st.turn.h];
  const two = hand.cards.length === 2;
  const rich = s.balance >= hand.bet;
  return {
    hit: true, stand: true, double: two && rich,
    split: two && rich && s.hands.length < MAX_HANDS && points(hand.cards[0]) === points(hand.cards[1]),
    surrender: two && !hand.split,
  };
}

export function act(st, id, move) {
  const can = options(st);
  if (!can || st.seats[st.turn.s].id !== id) return 'It is not your turn.';
  if (!Object.hasOwn(can, move) || !can[move]) return 'You cannot do that now.';
  const { s: i, h } = st.turn;
  const s = st.seats[i];
  const hand = s.hands[h];
  if (move === 'stand') hand.done = true;
  if (move === 'surrender') {
    hand.done = hand.surrendered = true;
    event(st, 'surrender', { s: i, h });
  }
  if (move === 'double') {
    pay(st, s, -hand.bet);
    hand.bet *= 2;
    hand.doubled = hand.done = true;
    event(st, 'double', { s: i, h, bet: hand.bet });
  }
  if (move === 'split') {
    pay(st, s, -hand.bet);
    const c = hand.cards.pop();
    hand.split = true;
    s.hands.splice(h + 1, 0, { cards: [c], bet: hand.bet, split: true });
    event(st, 'split', { s: i, h });
  }
  if (move === 'hit' || move === 'double') {
    dealTo(st, i, h);
    if (value(hand.cards).total > 21) {
      hand.done = hand.bust = true;
      event(st, 'bust', { s: i, h });
    }
  }
  advance(st);
}

function settle(st) {
  st.phase = 'settle';
  st.turn = null;
  st.hidden = false;
  const who = inPlay(st);
  event(st, 'flip', { c: st.dealer[1] });
  const dealerBj = value(st.dealer).total === 21;
  const live = who.some((i) => st.seats[i].hands.some((h) => !h.bust && !h.surrendered && !isBlackjack(h)));
  // The dealer stands on every 17, soft or hard.
  if (live && !dealerBj) while (value(st.dealer).total < 17) dealDealer(st, false);
  const d = value(st.dealer).total;
  const bust = d > 21;
  event(st, 'dealer', { total: d, bust, bj: dealerBj, live });

  for (const i of who) {
    const s = st.seats[i];
    let back = 0;
    let staked = s.pp + s.tp + (s.ins ?? 0);
    if (s.ins) {
      const won = dealerBj ? s.ins * 3 : 0;
      back += won;
      event(st, 'insured', { s: i, won });
    }
    s.hands.forEach((hand, h) => {
      const mine = value(hand.cards).total;
      const bj = isBlackjack(hand);
      staked += hand.bet;
      if (hand.surrendered) [hand.result, hand.back] = ['surrender', Math.floor(hand.bet / 2)];
      else if (hand.bust) [hand.result, hand.back] = ['bust', 0];
      else if (bj && !dealerBj) [hand.result, hand.back] = ['blackjack', hand.bet + Math.ceil(hand.bet * 1.5)];
      else if (dealerBj && !bj) [hand.result, hand.back] = ['lose', 0];
      else if (bust || mine > d) [hand.result, hand.back] = ['win', hand.bet * 2];
      else if (mine === d) [hand.result, hand.back] = ['push', hand.bet];
      else [hand.result, hand.back] = ['lose', 0];
      back += hand.back;
      event(st, 'result', { s: i, h, r: hand.result, bet: hand.bet, back: hand.back });
    });
    pay(st, s, back);
    if (!s.bot) {
      const wins = s.hands.filter((h) => h.result === 'win' || h.result === 'blackjack').length;
      const x = (st.stats[s.id] ??= { hands: 0, wins: 0, best: 0 });
      x.hands += s.hands.length;
      x.wins += wins;
      x.best = Math.max(x.best, back - staked);
    }
  }
}

// What one connection may see. The hole card and the shoe never leave here early.
export function viewFor(st, id) {
  const you = seatOf(st, id);
  return {
    id: st.id, info: st.info, phase: st.phase, round: st.round, you,
    dealer: st.hidden ? st.dealer.slice(0, 1).concat(st.dealer.length > 1 ? [null] : []) : st.dealer,
    seats: st.seats.map((s) => s && {
      name: s.name, bot: s.bot, balance: s.balance, bet: s.bet, pp: s.pp, tp: s.tp, ready: s.ready, ins: s.ins, off: !!s.off, hands: s.hands,
    }),
    turn: st.turn, can: st.turn && st.turn.s === you ? options(st) : null, left: st.shoe.length - st.cut, used: st.used,
  };
}
