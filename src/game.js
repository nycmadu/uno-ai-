// The rules of Pile On!, with no networking. Every action mutates the state and
// returns an error string if it was not allowed, or undefined if it worked.
// Things worth animating are appended to state.events.

import { DEFAULTS } from '../public/js/rules.js';

export const MAX_PLAYERS = 8;
export const rulesOf = (st) => st.rules ?? DEFAULTS;

// Card: { id, s: suit 0-3 or null for wilds, v: '0'..'9' | 'skip' | 'rev' | '+2' | 'wild' | '+4' }
export function makeDeck() {
  const cards = [];
  const add = (s, v) => cards.push({ id: cards.length, s, v });
  for (let s = 0; s < 4; s++) {
    add(s, '0');
    for (const v of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'rev', '+2']) {
      add(s, v);
      add(s, v);
    }
  }
  for (let i = 0; i < 4; i++) {
    add(null, 'wild');
    add(null, '+4');
  }
  return cards;
}

function randomInt(n) {
  const buf = new Uint32Array(1);
  const limit = Math.floor(2 ** 32 / n) * n;
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
}

// Quick randomness, only for the futures an AI imagines while thinking.
export const quickInt = (n) => Math.floor(Math.random() * n);

export function shuffle(a, int = randomInt) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = int(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function newRoom(code) {
  return {
    code,
    phase: 'lobby', // lobby | play | over
    players: [], // { id, token, name, bot: level or null, wins, hand, called }
    order: [], // ids of the players in the current round
    turn: 0, // index into order
    turnNo: 0, // goes up every time the turn moves, used for the timer
    dir: 1,
    deck: [],
    discard: [],
    color: null,
    pending: 0, // cards the next player must take unless they stack
    drawn: null, // id of the card just drawn that may still be played
    exposed: null, // player who forgot to call their last card
    winner: null,
    voids: {}, // player id -> suit they last had to draw on
    rules: DEFAULTS, // see public/js/rules.js; fixed for the length of a round
    events: [],
  };
}

const find = (st, id) => st.players.find((p) => p.id === id);
export const currentId = (st) => (st.phase === 'play' ? st.order[st.turn] : null);
const top = (st) => st.discard[st.discard.length - 1];
const isDrawCard = (c) => c.v === '+2' || c.v === '+4';

export function addPlayer(st, id, token, name, bot = null) {
  if (st.players.length >= MAX_PLAYERS) return 'This room is full.';
  st.players.push({ id, token, name, bot, wins: 0, hand: [], called: false });
}

export function start(st, ids) {
  if (st.phase === 'play') return 'The round has already started.';
  if (ids.length < 2) return 'You need at least 2 players.';
  st.order = shuffle([...ids]);
  st.deck = shuffle(makeDeck());
  for (const p of st.players) {
    p.called = false;
    p.hand = st.order.includes(p.id) ? st.deck.splice(-rulesOf(st).handSize) : [];
  }
  // Always open on a number card so nobody is hit before they have played.
  const first = st.deck.findLastIndex((c) => /^\d$/.test(c.v));
  st.discard = st.deck.splice(first, 1);
  st.color = top(st).s;
  Object.assign(st, { phase: 'play', turn: 0, dir: 1, pending: 0, drawn: null, exposed: null, winner: null, voids: {} });
  st.turnNo++;
  st.events.push({ t: 'deal' });
}

export function canPlay(st, card) {
  if (st.pending > 0) {
    const { stacking } = rulesOf(st);
    return isDrawCard(card) && (stacking === 'any' || (stacking === 'same' && card.v === top(st).v));
  }
  if (st.drawn !== null && card.id !== st.drawn) return false;
  return card.s === null || card.s === st.color || card.v === top(st).v;
}

// Playing out of turn: only the very same card, and never onto a stack.
export function canJumpIn(st, id, card) {
  return rulesOf(st).jumpIn && st.phase === 'play' && currentId(st) !== id && st.order.includes(id)
    && !st.pending && card.s !== null && card.s === top(st).s && card.v === top(st).v;
}

function take(st, p, n) {
  let got = 0;
  for (; got < n; got++) {
    if (!st.deck.length) {
      if (st.discard.length < 2) break;
      st.deck = shuffle(st.discard.splice(0, st.discard.length - 1), st.imagined ? quickInt : randomInt);
      st.events.push({ t: 'shuffle' });
    }
    p.hand.push(st.deck.pop());
  }
  p.called = false;
  return got;
}

function advance(st, steps = 1) {
  const n = st.order.length;
  st.turn = (((st.turn + st.dir * steps) % n) + n) % n;
  st.drawn = null;
  st.turnNo++;
}

function finish(st, id) {
  st.phase = 'over';
  st.winner = id;
  st.pending = 0;
  st.drawn = null;
  st.exposed = null;
  const p = find(st, id);
  if (p) p.wins++;
  st.events.push({ t: 'win', by: id });
}

// Hands changed owner: nobody can be caught for a card they were just given.
function handsMoved(st) {
  st.exposed = null;
  st.voids = {};
  for (const id of st.order) {
    const p = find(st, id);
    p.called = p.hand.length === 1;
  }
}

// Extra effects an admin gave to number cards. Returns how far the turn moves.
function cardEffect(st, id, effect) {
  const n = st.order.length;
  const p = find(st, id);
  const nextId = st.order[(st.turn + st.dir + n) % n];
  const event = { t: 'effect', effect, by: id };
  st.events.push(event);
  if (effect === 'swap') {
    // Ties go to whoever plays soonest.
    let other = null;
    for (let i = 1; i < n; i++) {
      const q = find(st, st.order[(((st.turn + st.dir * i) % n) + n) % n]);
      if (!other || q.hand.length < other.hand.length) other = q;
    }
    [p.hand, other.hand] = [other.hand, p.hand];
    event.who = other.id;
    handsMoved(st);
  } else if (effect === 'pass') {
    const hands = st.order.map((q) => find(st, q).hand);
    st.order.forEach((q, i) => (find(st, q).hand = hands[(i - st.dir + n) % n]));
    handsMoved(st);
  } else if (effect === 'others') {
    for (const q of st.order) if (q !== id) take(st, find(st, q), 1);
  } else if (effect === 'next') {
    event.who = nextId;
    take(st, find(st, nextId), 1);
  } else if (effect === 'skip') {
    event.who = nextId;
    return 2;
  } else if (effect === 'reverse') {
    st.dir *= -1;
    return n === 2 ? 2 : 1;
  } else if (effect === 'again') return 0;
  return 1;
}

export function play(st, id, cardId, color) {
  const p = find(st, id);
  const jump = !!p && p.hand.some((c) => c.id === cardId && canJumpIn(st, id, c));
  if (currentId(st) !== id && !jump) return 'It is not your turn.';
  const i = p.hand.findIndex((c) => c.id === cardId);
  if (i < 0) return 'You do not have that card.';
  const card = p.hand[i];
  if (!jump && !canPlay(st, card)) return st.pending ? 'You can’t stack that. Take the cards.' : 'That card does not match.';
  if (card.s === null && ![0, 1, 2, 3].includes(color)) return 'Pick a color for the wild card.';

  if (jump) {
    st.turn = st.order.indexOf(id);
    st.drawn = null;
    st.events.push({ t: 'jump', by: id });
  }
  p.hand.splice(i, 1);
  st.discard.push(card);
  st.color = card.s === null ? color : card.s;
  st.exposed = null;
  st.events.push({ t: 'play', by: id, card, color: st.color });
  if (!p.hand.length) return finish(st, id);
  if (p.hand.length === 1 && !p.called) st.exposed = id;

  let steps = 1;
  if (card.v === '+2') st.pending += 2;
  if (card.v === '+4') st.pending += 4;
  if (card.v === 'rev') {
    st.dir *= -1;
    st.events.push({ t: 'reverse' });
  }
  // With two players a reverse works like a skip.
  if (card.v === 'skip' || (card.v === 'rev' && st.order.length === 2)) steps = 2;
  if (card.v === 'skip') {
    const n = st.order.length;
    st.events.push({ t: 'skip', who: st.order[(st.turn + st.dir + n) % n] });
  }
  const effect = rulesOf(st).cards[card.v];
  if (effect && effect !== 'none') steps = cardEffect(st, id, effect);
  advance(st, steps);
}

export function draw(st, id) {
  if (currentId(st) !== id) return 'It is not your turn.';
  if (st.drawn !== null) return 'You already drew a card.';
  const p = find(st, id);
  st.exposed = null;
  if (st.pending) {
    delete st.voids[id];
    const n = take(st, p, st.pending);
    st.pending = 0;
    st.events.push({ t: 'draw', by: id, n, penalty: true });
    return advance(st);
  }
  st.voids[id] = st.color;
  let n = take(st, p, 1);
  if (rulesOf(st).drawing === 'until') while (n && !canPlay(st, p.hand.at(-1)) && take(st, p, 1)) n++;
  st.events.push({ t: 'draw', by: id, n });
  const card = p.hand[p.hand.length - 1];
  if (n && canPlay(st, card)) st.drawn = card.id;
  else advance(st);
}

export function pass(st, id) {
  if (currentId(st) !== id) return 'It is not your turn.';
  if (st.drawn === null) return 'Draw a card first.';
  advance(st);
}

// Allowed once you are down to a single card and nobody has caught you yet.
export const canCall = (st, id) => st.phase === 'play' && st.exposed === id;

export function call(st, id) {
  if (!canCall(st, id)) return 'You cannot call that now.';
  find(st, id).called = true;
  st.exposed = null;
  st.events.push({ t: 'call', by: id });
}

export function catchPlayer(st, id) {
  if (st.phase !== 'play' || !st.order.includes(id)) return 'You are not in this round.';
  if (!st.exposed || st.exposed === id) return 'Too late, nobody to catch.';
  const who = st.exposed;
  st.exposed = null;
  const n = take(st, find(st, who), rulesOf(st).caught);
  st.events.push({ t: 'caught', who, by: id, n });
}

// The round clock ran out: fewest cards wins. A stack still waiting to be taken
// counts against the player facing it, and a tie goes to whoever plays next.
export function endRound(st) {
  if (st.phase !== 'play') return;
  if (st.pending) take(st, find(st, currentId(st)), st.pending);
  const n = st.order.length;
  let best = null;
  for (let i = 0; i < n; i++) {
    const p = find(st, st.order[(((st.turn + st.dir * i) % n) + n) % n]);
    if (!best || p.hand.length < best.hand.length) best = p;
  }
  st.events.push({ t: 'time' });
  finish(st, best.id);
}

// The turn clock ran out: take the cards, or draw one and move on.
export function timeout(st) {
  const id = currentId(st);
  if (!id) return;
  if (st.drawn === null) draw(st, id);
  if (currentId(st) === id && st.drawn !== null) pass(st, id);
}

export function removePlayer(st, id) {
  const p = find(st, id);
  if (!p) return;
  st.players = st.players.filter((q) => q !== p);
  const i = st.order.indexOf(id);
  if (i < 0) return;
  const wasTurn = i === st.turn;
  st.order.splice(i, 1);
  if (st.phase !== 'play') return;
  st.events.push({ t: 'left', name: p.name });
  if (st.exposed === id) st.exposed = null;
  st.discard.unshift(...p.hand); // back under the pile, to be reshuffled later
  if (st.order.length === 1) return finish(st, st.order[0]);
  if (i < st.turn) st.turn--;
  else if (wasTurn) {
    // The seat after the leaver now sits at index i, or i - 1 going backwards.
    const n = st.order.length;
    st.turn = (((st.dir === 1 ? i : i - 1) % n) + n) % n;
    st.drawn = null;
    st.turnNo++;
  }
}

// What one player is allowed to see. Other hands are only ever sent as counts.
export function viewFor(st, id, connected, remaining) {
  const me = find(st, id);
  const mine = currentId(st) === id;
  return {
    code: st.code,
    phase: st.phase,
    you: id,
    host: hostId(st, connected),
    players: st.players.map((p) => ({
      id: p.id,
      name: p.name,
      bot: p.bot,
      wins: p.wins,
      count: p.hand.length,
      called: p.called,
      online: !!p.bot || connected.has(p.id),
    })),
    order: st.order,
    turn: currentId(st),
    dir: st.dir,
    top: top(st) ?? null,
    color: st.color,
    pending: st.pending,
    deckCount: st.deck.length,
    exposed: st.exposed,
    winner: st.winner,
    hand: me ? me.hand : [],
    playable: me ? me.hand.filter((c) => (mine ? canPlay(st, c) : canJumpIn(st, id, c))).map((c) => c.id) : [],
    rules: rulesOf(st),
    drawn: mine ? st.drawn : null,
    canCall: canCall(st, id),
    remaining,
    events: st.events,
  };
}

export function hostId(st, connected) {
  const people = st.players.filter((p) => !p.bot);
  return (people.find((p) => connected.has(p.id)) ?? people[0])?.id ?? null;
}
