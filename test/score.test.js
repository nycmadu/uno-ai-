import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../src/game.js';
import { closeScore, leaveScore, openScore } from '../src/score.js';

function round(...players) {
  const st = g.newRoom('TEST2');
  players.forEach(([user, bot], i) => {
    g.addPlayer(st, `p${i}`, null, `P${i}`, bot);
    st.players[i].user = user;
  });
  g.start(st, st.players.map((p) => p.id));
  openScore(st);
  return st;
}

test('a finished round is saved once, for signed-in people only', () => {
  const st = round(['ann'], ['bob'], [null], [undefined, 'hard']);
  assert.deepEqual(closeScore(st), []); // still playing
  st.phase = 'over';
  st.winner = 'p1';
  assert.deepEqual(closeScore(st), [{ user: 'ann', mode: 'friends', won: false }, { user: 'bob', mode: 'friends', won: true }]);
  assert.deepEqual(closeScore(st), []);
});

test('games against AI count under the easiest AI', () => {
  assert.equal(round(['ann'], [undefined, 'hard']).score.mode, 'hard');
  assert.equal(round(['ann'], [undefined, 'hard'], [undefined, 'easy']).score.mode, 'easy');
});

test('leaving mid-round is one loss', () => {
  const st = round(['ann'], [undefined, 'easy']);
  assert.deepEqual(leaveScore(st, 'p0'), [{ user: 'ann', mode: 'easy', won: false }]);
  g.removePlayer(st, 'p0');
  assert.deepEqual(closeScore(st), []);
});

test('an account playing itself does not count', () => {
  assert.deepEqual(round(['ann'], ['ann']).score.seats, []);
});
