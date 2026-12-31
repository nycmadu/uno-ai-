import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../src/game.js';
import { botStep } from '../src/bot.js';
import { DEFAULTS, EFFECTS, NUMBERS, cleanRules, describeRules } from '../public/js/rules.js';

let nextId = 1000;
const card = (s, v) => ({ id: nextId++, s, v });
const filler = (n = 3) => Array.from({ length: n }, () => card(1, '1'));

// Suit 0, value 5 on the pile. p0 to play.
function table(rules, ...hands) {
  const st = g.newRoom('TEST2');
  hands.forEach((hand, i) => {
    g.addPlayer(st, `p${i}`, null, `P${i}`);
    st.players[i].hand = hand;
  });
  return Object.assign(st, {
    phase: 'play', order: hands.map((_, i) => `p${i}`), color: 0, discard: [card(0, '5')],
    deck: Array.from({ length: 40 }, () => card(3, '9')), rules: cleanRules(rules),
  });
}
const sizes = (st) => st.players.map((p) => p.hand.length);
const with7 = (effect) => ({ cards: { 7: effect } });

test('bad settings fall back to the normal rules', () => {
  assert.deepEqual(cleanRules(undefined), DEFAULTS);
  assert.deepEqual(cleanRules({ handSize: 500, stacking: 'toString', jumpIn: 'yes', cards: { 7: 'constructor', 8: 4, x: 'swap' } }), DEFAULTS);
});

test('swap trades with the smallest hand, and nobody can be caught for it', () => {
  const seven = card(0, '7');
  const st = table(with7('swap'), [seven, ...filler(4)], filler(3), filler(1));
  assert.equal(g.play(st, 'p0', seven.id), undefined);
  assert.deepEqual(sizes(st), [1, 3, 4]);
  assert.equal(st.exposed, null);
  assert.equal(st.players[0].called, true);
  assert.equal(g.currentId(st), 'p1');
});

test('pass moves every hand the way play is going', () => {
  for (const [dir, want] of [[1, [5, 1, 3]], [-1, [3, 5, 1]]]) {
    const seven = card(0, '7');
    const st = table(with7('pass'), [seven, ...filler(1)], filler(3), filler(5));
    st.dir = dir;
    g.play(st, 'p0', seven.id);
    assert.deepEqual(sizes(st), want);
  }
});

test('the other card effects', () => {
  const run = (effect, players = 3) => {
    const seven = card(0, '7');
    const st = table(with7(effect), ...[[seven, ...filler()], filler(), filler()].slice(0, players));
    g.play(st, 'p0', seven.id);
    return [sizes(st), g.currentId(st)];
  };
  assert.deepEqual(run('others'), [[3, 4, 4], 'p1']);
  assert.deepEqual(run('next'), [[3, 4, 3], 'p1']);
  assert.deepEqual(run('skip'), [[3, 3, 3], 'p2']);
  assert.deepEqual(run('reverse'), [[3, 3, 3], 'p2']);
  assert.deepEqual(run('reverse', 2), [[3, 3], 'p0']);
  assert.deepEqual(run('again'), [[3, 3, 3], 'p0']);
  assert.deepEqual(run('none'), [[3, 3, 3], 'p1']);
});

test('winning with an effect card ends the round before the effect', () => {
  const seven = card(0, '7');
  const st = table(with7('swap'), [seven], filler());
  g.play(st, 'p0', seven.id);
  assert.equal(st.winner, 'p0');
});

test('stacking can be limited or switched off', () => {
  const two = card(1, '+2'), four = card(null, '+4');
  for (const [stacking, twoOk, fourOk] of [['any', true, true], ['same', true, false], ['off', false, false]]) {
    const start = card(0, '+2');
    const st = table({ stacking }, [start, ...filler()], [two, four, ...filler()]);
    g.play(st, 'p0', start.id);
    assert.deepEqual([g.canPlay(st, two), g.canPlay(st, four)], [twoOk, fourOk], stacking);
  }
});

test('draw until you can play', () => {
  const st = table({ drawing: 'until' }, filler(), filler());
  st.deck = [card(0, '2'), card(3, '9'), card(3, '9')]; // drawn from the end
  g.draw(st, 'p0');
  assert.equal(st.players[0].hand.length, 6);
  assert.equal(st.drawn, st.players[0].hand.at(-1).id);
});

test('jumping in needs the rule, the identical card and no stack', () => {
  const same = card(0, '5'), close = card(2, '5');
  let st = table({}, filler(), filler(), [same, ...filler()]);
  assert.ok(g.play(st, 'p2', same.id));
  st = table({ jumpIn: true }, filler(), filler(), [same, close, ...filler()]);
  assert.deepEqual(g.viewFor(st, 'p2', new Set(), 0).playable, [same.id]);
  assert.ok(g.play(st, 'p2', close.id));
  assert.equal(g.play(st, 'p2', same.id), undefined);
  assert.equal(g.currentId(st), 'p0'); // play carries on from the jumper
  st = table({ jumpIn: true }, filler(), [card(0, '5'), ...filler()]);
  st.pending = 2;
  assert.ok(g.play(st, 'p1', st.players[1].hand[0].id));
});

test('AI rounds finish and keep all 108 cards under every kind of rule', () => {
  const effects = Object.keys(EFFECTS);
  for (let i = 0; i < 24; i++) {
    const st = g.newRoom('TEST2');
    const levels = ['easy', 'medium', 'easy', i % 8 ? 'medium' : 'hard'].slice(0, 2 + (i % 3));
    levels.forEach((level, k) => g.addPlayer(st, `p${k}`, null, `P${k}`, level));
    st.rules = cleanRules({
      handSize: 3 + (i % 8), stacking: ['any', 'same', 'off'][i % 3], drawing: i % 2 ? 'until' : 'one', caught: 1 + (i % 4), jumpIn: true,
      cards: Object.fromEntries(NUMBERS.map((n) => [n, effects[(Number(n) + i) % effects.length]])),
    });
    g.start(st, st.players.map((p) => p.id));
    assert.ok(st.players.every((p) => p.hand.length === 3 + (i % 8)));
    // Hands that keep changing owner can go on for ages; the round clock ends those.
    for (let k = 0; k < 1500 && st.phase === 'play'; k++) {
      botStep(st);
      st.events = [];
      const all = [...st.deck, ...st.discard, ...st.players.flatMap((p) => p.hand)].map((c) => c.id);
      assert.equal(new Set(all).size, 108);
      assert.equal(all.length, 108);
    }
    g.endRound(st);
    assert.equal(st.phase, 'over');
  }
});

test('How to play always covers what was changed', () => {
  assert.ok(describeRules(DEFAULTS).every((r) => !r.custom));
  const rows = describeRules(cleanRules({ handSize: 5, stacking: 'off', jumpIn: true, roundMinutes: 0, cards: { 0: 'pass', 7: 'swap' } }));
  const text = JSON.stringify(rows.filter((r) => r.custom));
  for (const bit of ['Start with 5 cards', 'No stacking', 'Jump in', 'no time limit', '0: Pass all hands', '7: Swap hands']) assert.ok(text.includes(bit), bit);
});
