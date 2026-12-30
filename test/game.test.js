import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../src/game.js';

let nextId = 1000;
const card = (s, v) => ({ id: nextId++, s, v });

// A round in progress with known hands and suit 0, value 5 on the pile.
function table(...hands) {
  const st = g.newRoom('TEST2');
  hands.forEach((hand, i) => {
    g.addPlayer(st, `p${i}`, `t${i}`, `P${i}`);
    st.players[i].hand = hand;
  });
  Object.assign(st, {
    phase: 'play',
    order: hands.map((_, i) => `p${i}`),
    deck: Array.from({ length: 40 }, () => card(3, '9')),
    discard: [card(0, '5')],
    color: 0,
  });
  return st;
}
const filler = () => [card(1, '1'), card(1, '1'), card(1, '1')];

test('deck has 108 unique cards and every deal gives 7 each', () => {
  assert.equal(new Set(g.makeDeck().map((c) => c.id)).size, 108);
  const st = g.newRoom('TEST2');
  for (const id of ['a', 'b', 'c']) g.addPlayer(st, id, id, id);
  assert.equal(g.start(st, ['a', 'b', 'c']), undefined);
  assert.deepEqual(st.players.map((p) => p.hand.length), [7, 7, 7]);
  assert.match(st.discard[0].v, /^\d$/);
  assert.equal(st.deck.length, 108 - 21 - 1);
});

test('every AI level deals 7 cards to everyone, first round and rematch', () => {
  for (const level of ['easy', 'medium', 'hard']) {
    const st = g.newRoom('TEST2');
    g.addPlayer(st, 'me', 'me', 'Me');
    g.addPlayer(st, 'ai', null, 'AI', level);
    for (let round = 0; round < 2; round++) {
      assert.equal(g.start(st, ['me', 'ai']), undefined);
      assert.deepEqual(st.players.map((p) => p.hand.length), [7, 7], level);
      st.phase = 'over';
    }
  }
});

test('+2 stacks on +4, +4 on +2, any suit, and the total carries', () => {
  const a = card(null, '+4'), b = card(2, '+2'), c = card(null, '+4');
  const st = table([a, ...filler()], [b, ...filler()], [c, ...filler()]);
  assert.equal(g.play(st, 'p0', a.id, 3), undefined);
  assert.equal(g.play(st, 'p1', b.id), undefined); // suit 2 onto called suit 3
  assert.equal(st.color, 2);
  assert.equal(g.play(st, 'p2', c.id, 1), undefined);
  assert.equal(st.pending, 10);
  assert.equal(g.draw(st, 'p0'), undefined);
  assert.equal(st.players[0].hand.length, 13);
  assert.equal(st.pending, 0);
  assert.equal(g.currentId(st), 'p1'); // taking the cards costs the turn
});

test('nothing but a draw card can answer a draw card', () => {
  const a = card(0, '+2'), wild = card(null, 'wild'), same = card(0, '3');
  const st = table([a, ...filler()], [wild, same, ...filler()]);
  g.play(st, 'p0', a.id);
  assert.ok(g.play(st, 'p1', wild.id, 0));
  assert.ok(g.play(st, 'p1', same.id));
});

test('matching, turn order, skip and reverse', () => {
  const bad = card(1, '7'), skip = card(0, 'skip'), rev = card(0, 'rev');
  const st = table([bad, skip, ...filler()], filler(), [rev, ...filler()]);
  assert.ok(g.play(st, 'p0', bad.id));
  assert.ok(g.play(st, 'p1', st.players[1].hand[0].id));
  g.play(st, 'p0', skip.id);
  assert.equal(g.currentId(st), 'p2');
  g.play(st, 'p2', rev.id);
  assert.equal(g.currentId(st), 'p1');
});

test('reverse with two players gives another turn', () => {
  const rev = card(0, 'rev');
  const st = table([rev, ...filler()], filler());
  g.play(st, 'p0', rev.id);
  assert.equal(g.currentId(st), 'p0');
});

test('a drawn card may be played or kept, but nothing else', () => {
  const match = card(0, '2');
  const st = table([match, ...filler()], filler());
  st.deck.push(card(0, '8'));
  g.draw(st, 'p0');
  assert.equal(g.currentId(st), 'p0');
  assert.ok(g.play(st, 'p0', match.id));
  assert.ok(g.draw(st, 'p0'));
  assert.equal(g.pass(st, 'p0'), undefined);
  assert.equal(g.currentId(st), 'p1');
});

test('forgetting the last-card call can be caught; calling is safe', () => {
  const a = card(0, '1');
  let st = table([a, card(1, '1')], filler());
  g.play(st, 'p0', a.id);
  assert.equal(g.catchPlayer(st, 'p1'), undefined);
  assert.equal(st.players[0].hand.length, 3);

  st = table([a, card(1, '1')], filler());
  assert.ok(g.call(st, 'p0')); // two cards: too early
  g.play(st, 'p0', a.id);
  assert.equal(g.canCall(st, 'p0'), true);
  assert.equal(g.call(st, 'p0'), undefined);
  assert.ok(g.catchPlayer(st, 'p1'));
});

test('when the round clock ends, fewest cards wins and a stack counts', () => {
  let st = table(filler(), filler().slice(1), filler());
  g.endRound(st);
  assert.equal(st.winner, 'p1');
  st = table(filler().slice(1), filler());
  st.pending = 4;
  g.endRound(st);
  assert.equal(st.winner, 'p1');
});

test('emptying your hand wins', () => {
  const a = card(0, '1');
  const st = table([a], filler());
  g.play(st, 'p0', a.id);
  assert.equal(st.phase, 'over');
  assert.equal(st.winner, 'p0');
});

test('the pile is reshuffled when the deck runs out', () => {
  const st = table(filler(), filler());
  st.deck = [];
  st.discard = [card(3, '1'), card(3, '2'), card(0, '5')];
  st.pending = 6;
  g.draw(st, 'p0'); // only 2 cards exist to take
  assert.equal(st.players[0].hand.length, 5);
  assert.equal(st.discard.length, 1);
});

test('leaving mid-round passes the turn in both directions', () => {
  for (const [dir, next] of [[1, 'p2'], [-1, 'p0']]) {
    const st = table(filler(), filler(), filler());
    st.turn = 1;
    st.dir = dir;
    g.removePlayer(st, 'p1');
    assert.equal(g.currentId(st), next);
  }
  const st = table(filler(), filler());
  g.removePlayer(st, 'p0');
  assert.equal(st.winner, 'p1');
});

test('views never contain another hand or any token', () => {
  const secret = card(2, '6');
  const st = table(filler(), [secret]);
  const json = JSON.stringify(g.viewFor(st, 'p0', new Set(['p0', 'p1']), 0));
  assert.ok(!json.includes(`"id":${secret.id}`));
  assert.ok(!json.includes('token'));
});

test('random full games always finish with all 108 cards accounted for', () => {
  for (let n = 0; n < 200; n++) {
    const st = g.newRoom('TEST2');
    const ids = Array.from({ length: 2 + (n % 7) }, (_, i) => `p${i}`);
    ids.forEach((id) => g.addPlayer(st, id, id, id));
    g.start(st, ids);
    for (let i = 0; i < 5000 && st.phase === 'play'; i++) {
      const id = g.currentId(st);
      const hand = st.players.find((p) => p.id === id).hand;
      const ok = hand.find((c) => g.canPlay(st, c));
      if (ok) assert.equal(g.play(st, id, ok.id, i % 4), undefined);
      else g.timeout(st);
      st.events = [];
      const all = [...st.deck, ...st.discard, ...st.players.flatMap((p) => p.hand)];
      assert.equal(new Set(all.map((c) => c.id)).size, 108);
      assert.equal(all.length, 108);
    }
    assert.equal(st.phase, 'over');
  }
});
