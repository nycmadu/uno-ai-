import assert from 'node:assert/strict';
import test from 'node:test';
import * as g from '../../src/game.js';
import { botDue, botStep } from '../../src/bot.js';

export function playRound(levels) {
  const st = g.newRoom('TEST2');
  levels.forEach((level, i) => g.addPlayer(st, `p${i}`, null, `P${i}`, level));
  g.start(st, st.players.map((p) => p.id));
  for (let i = 0; i < 20000 && st.phase === 'play'; i++) {
    assert.ok(botDue(st));
    botStep(st);
    st.events = [];
    assert.equal(st.deck.length + st.discard.length + st.players.reduce((n, p) => n + p.hand.length, 0), 108);
  }
  assert.equal(st.phase, 'over');
  return st.players.find((p) => p.id === st.winner).bot;
}

export function winRate(a, b, rounds) {
  let wins = 0;
  for (let i = 0; i < rounds; i++) if (playRound([a, b]) === a) wins++;
  return wins / rounds;
}

export function expectBetter(a, b, rounds, least) {
  test(`${a} AI beats ${b}`, (t) => {
    const rate = winRate(a, b, rounds);
    t.diagnostic(`${a} won ${(rate * 100).toFixed(1)}% of ${rounds}`);
    assert.ok(rate > least);
  });
}
