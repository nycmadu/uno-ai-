// AI players. A bot decides from its own hand and public information only
// (card counts, and which suits opponents had to draw on), like a person would.
import * as game from './game.js';

export const LEVELS = {
  easy: { call: 0.4, catch: 0.15 },
  medium: { call: 0.85, catch: 0.5 },
  hard: { call: 1, catch: 0.95 },
};
const ROLLOUTS = 250;
const NAMES = ['Juniper', 'Rook', 'Pixel', 'Marlow', 'Echo', 'Tansy', 'Bram', 'Odette'];

export function botName(st) {
  return NAMES.find((n) => !st.players.some((p) => p.name === n)) ?? 'Robot';
}

const byId = (st, id) => st.players.find((p) => p.id === id);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const suitCount = (hand, s) => hand.filter((c) => c.s === s).length;

function scoreMedium(st, hand, card) {
  if (card.v === '+4') return -20;
  if (card.v === 'wild') return -10;
  return suitCount(hand, card.s) + (/^\d$/.test(card.v) ? 0 : 1.5);
}

// The suit the rest of the hand has most of.
function bestSuit(hand) {
  return [0, 1, 2, 3].reduce((best, s) => (suitCount(hand, s) > suitCount(hand, best) ? s : best));
}

function mediumMove(st, hand) {
  const options = hand.filter((c) => game.canPlay(st, c));
  if (!options.length) return null;
  // Answering a stack: spend a +2 before a +4.
  const card = st.pending
    ? options.find((c) => c.v === '+2') ?? options[0]
    : options.reduce((best, c) => (scoreMedium(st, hand, c) > scoreMedium(st, hand, best) ? c : best));
  return { card, suit: card.s === null ? bestSuit(hand) : undefined };
}

function easyMove(st, hand) {
  const options = hand.filter((c) => game.canPlay(st, c));
  if (!options.length || (Math.random() < 0.2 && st.drawn === null)) return null;
  const card = pick(options);
  return { card, suit: card.s === null ? pick([0, 1, 2, 3]) : undefined };
}

// Hard looks ahead: guess what everyone might hold, play the round out many
// times for each possible move, and take the move that wins most often.
function hardMove(st, me) {
  const moves = [];
  const seen = new Set();
  for (const card of me.hand) {
    const face = `${card.s}|${card.v}`;
    if (seen.has(face) || !game.canPlay(st, card)) continue;
    seen.add(face);
    if (card.s !== null) moves.push({ card, wins: 0 });
    else {
      const suits = [0, 1, 2, 3].filter((s) => suitCount(me.hand, s));
      for (const suit of suits.length ? suits : [0]) moves.push({ card, suit, wins: 0 });
    }
  }
  if (!moves.length) return null;
  moves.push({ card: null, wins: 0 }); // drawing, or keeping the drawn card
  for (let i = 0; i < ROLLOUTS; i++) {
    const guess = imagine(st, me); // the same guess for every move, to compare fairly
    for (const move of moves) move.wins += rollout(guess, me.id, move);
  }
  const best = moves.reduce((a, b) => (b.wins > a.wins ? b : a));
  return best.card ? best : null;
}

function copy(st) {
  return {
    ...st,
    imagined: true,
    order: [...st.order],
    deck: [...st.deck],
    discard: [...st.discard],
    voids: { ...st.voids },
    players: st.players.map((p) => ({ ...p, hand: [...p.hand] })),
    events: [],
  };
}

// Replace everything this bot cannot see with a random deal of the unseen cards.
function imagine(st, me) {
  const known = new Set([...me.hand, ...st.discard].map((c) => c.id));
  const unseen = game.shuffle(game.makeDeck().filter((c) => !known.has(c.id)), game.quickInt);
  const guess = copy(st);
  for (const p of guess.players) {
    if (p.id === me.id) continue;
    const n = p.hand.length;
    // Someone who just had to draw on a suit probably still has none of it.
    const avoid = st.voids[p.id];
    p.hand = [];
    for (let i = unseen.length - 1; i >= 0 && p.hand.length < n; i--) {
      if (unseen[i].s !== avoid || avoid === undefined) p.hand.push(unseen.splice(i, 1)[0]);
    }
    while (p.hand.length < n) p.hand.push(unseen.pop());
  }
  guess.deck = unseen;
  return guess;
}

function rollout(guess, id, first) {
  const st = copy(guess);
  let move = first;
  for (let i = 0; i < 300 && st.phase === 'play'; i++) {
    const p = byId(st, game.currentId(st));
    if (i) move = mediumMove(st, p.hand);
    if (move?.card) {
      p.called = true;
      game.play(st, p.id, move.card.id, move.suit);
    } else if (st.drawn === null) game.draw(st, p.id);
    else game.pass(st, p.id);
  }
  return st.winner === id ? 1 : 0;
}

const catchKey = (st) => `${st.exposed}:${st.turnNo}`;
const catchers = (st) =>
  st.exposed && st.catchTried !== catchKey(st)
    ? st.order.map((id) => byId(st, id)).filter((p) => p.bot && p.id !== st.exposed)
    : [];

export const botDue = (st) =>
  st.phase === 'play' && (!!byId(st, game.currentId(st))?.bot || catchers(st).length > 0);

// Do one thing a bot would do now: catch someone, or take its turn.
export function botStep(st) {
  if (st.phase !== 'play') return;
  const watching = catchers(st);
  if (watching.length) {
    st.catchTried = catchKey(st);
    const caughtBy = watching.find((p) => Math.random() < LEVELS[p.bot].catch);
    if (caughtBy) return void game.catchPlayer(st, caughtBy.id);
  }
  const me = byId(st, game.currentId(st));
  if (!me?.bot) return;
  const move = me.bot === 'hard' ? hardMove(st, me)
    : me.bot === 'medium' && Math.random() < 0.75 ? mediumMove(st, me.hand) // the odd careless turn
    : easyMove(st, me.hand);
  if (!move) return void (st.drawn === null ? game.draw(st, me.id) : game.pass(st, me.id));
  if (me.hand.length === 2 && Math.random() < LEVELS[me.bot].call) game.call(st, me.id);
  game.play(st, me.id, move.card.id, move.suit);
}
