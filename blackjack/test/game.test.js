import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advice, isBlackjack, pairKind, plus3Kind, value } from '../public/js/shared.js';
import * as g from '../src/game.js';

const info = { name: 'T', min: 10, max: 500 };
// Cards are listed in the order they come out: players, dealer up, players, hole, then draws.
function table(cards, bets = [{ bet: 100 }], balance = 1000) {
  const st = g.newTable('t', info);
  bets.forEach((b, i) => assert.equal(g.sit(st, i, { id: `p${i}`, name: `P${i}`, balance }), undefined));
  g.openBets(st);
  bets.forEach((b, i) => assert.equal(g.bet(st, `p${i}`, b), undefined));
  st.shoe = [...Array(100).fill('2c'), ...cards.split(' ').reverse()];
  st.cut = 50;
  g.deal(st);
  return st;
}
const bal = (st, i = 0) => st.seats[i].balance;
const result = (st, i = 0) => st.seats[i].hands.map((h) => h.result).join();

test('hand values', () => {
  assert.deepEqual(value(['As', 'Kh']), { total: 21, soft: true });
  assert.deepEqual(value(['As', 'Ah', '9c']), { total: 21, soft: true });
  assert.deepEqual(value(['As', '9h', '5c']), { total: 15, soft: false });
  assert.equal(isBlackjack({ cards: ['As', 'Th'], split: true }), false);
});

test('a shoe is six full decks', () => {
  const shoe = g.freshShoe();
  assert.equal(shoe.length, 312);
  assert.equal(new Set(shoe).size, 52);
  assert.equal(shoe.filter((c) => c === 'As').length, 6);
});

test('blackjack pays 3 to 2 at once', () => {
  const st = table('As 9c Kd 7h');
  assert.equal(st.phase, 'settle');
  assert.equal(result(st), 'blackjack');
  assert.equal(bal(st), 1150);
  assert.equal(st.dealer.length, 2, 'dealer does not draw against only a blackjack');
});

test('dealer blackjack beats 21 but pushes blackjack', () => {
  const st = table('Ts As Kc 9d Kd Ah', [{ bet: 100 }, { bet: 100 }]);
  assert.equal(st.phase, 'settle');
  assert.deepEqual([result(st, 0), result(st, 1)], ['lose', 'push']);
  assert.deepEqual([bal(st, 0), bal(st, 1)], [900, 1000]);
});

test('insurance pays 2 to 1', () => {
  const st = table('Ts Ac 9d Kh');
  assert.equal(st.phase, 'insure');
  assert.equal(g.insure(st, 'p0', true), undefined);
  assert.equal(st.phase, 'settle');
  assert.equal(bal(st), 1000);
});

test('insurance is lost when there is no blackjack', () => {
  const st = table('Ts Ac 9d 7h');
  g.insure(st, 'p0', true);
  assert.equal(st.phase, 'play');
  g.act(st, 'p0', 'stand');
  assert.equal(result(st), 'win'); // 19 against soft 18
  assert.equal(bal(st), 1050);
});

test('dealer stands on soft 17 and draws to 16', () => {
  let st = table('Ts 6c 8d Ah');
  g.act(st, 'p0', 'stand');
  assert.equal(st.dealer.length, 2);
  assert.equal(result(st), 'win');
  st = table('Ts 6c 8d Th 5d');
  g.act(st, 'p0', 'stand');
  assert.equal(st.dealer.length, 3);
  assert.equal(result(st), 'lose');
});

test('bust loses even when the dealer would bust', () => {
  const st = table('Ts 6c 8d Th Kd Kh');
  g.act(st, 'p0', 'hit');
  assert.equal(result(st), 'bust');
  assert.equal(st.dealer.length, 2);
  assert.equal(bal(st), 900);
});

test('double takes one card for twice the bet', () => {
  const st = table('6s 6c 5d Th Td 9h');
  assert.equal(g.act(st, 'p0', 'double'), undefined);
  assert.equal(result(st), 'win');
  assert.equal(bal(st), 1200);
});

test('split plays each hand, and 21 after a split is not blackjack', () => {
  const st = table('8s 6c 8d Th 3h Kc Ts 9h');
  assert.equal(g.act(st, 'p0', 'split'), undefined);
  assert.deepEqual(st.seats[0].hands[0].cards, ['8s', '3h']);
  assert.equal(g.options(st).surrender, false);
  g.act(st, 'p0', 'double'); // 8+3+K = 21
  assert.deepEqual(st.seats[0].hands[1].cards, ['8d', 'Ts']);
  g.act(st, 'p0', 'stand'); // dealer 16 draws 9
  assert.equal(result(st), 'win,win');
  assert.equal(bal(st), 1000 + 200 + 100);
});

test('split aces get one card each', () => {
  const st = table('As 6c Ad Th Ks 5h 8d');
  g.act(st, 'p0', 'split');
  assert.equal(st.phase, 'settle');
  assert.equal(result(st), 'win,win'); // dealer 16 + 8 busts
  assert.equal(bal(st), 1200);
});

test('at most four hands', () => {
  const st = table('8s 6c 8d Th 8h 8c 8s 2h 2h 2h 2h');
  for (let i = 0; i < 3; i++) assert.equal(g.act(st, 'p0', 'split'), undefined);
  assert.equal(st.seats[0].hands.length, 4);
  assert.equal(g.options(st).split, false);
});

test('surrender returns half', () => {
  const st = table('Ts 9c 6d 9h');
  g.act(st, 'p0', 'surrender');
  assert.equal(bal(st), 950);
});

test('side bets', () => {
  assert.equal(pairKind(['8s', '8s']), 'perfect');
  assert.equal(pairKind(['8s', '8c']), 'coloured');
  assert.equal(pairKind(['8s', '8h']), 'mixed');
  assert.equal(pairKind(['Ts', 'Ks']), null);
  assert.equal(plus3Kind(['As', 'Ks'], 'Qs'), 'straightFlush');
  assert.equal(plus3Kind(['As', '2h'], '3s'), 'straight');
  assert.equal(plus3Kind(['Ks', 'Ah'], '2s'), null);
  assert.equal(plus3Kind(['9s', '2s'], 'Ks'), 'flush');
  assert.equal(plus3Kind(['9s', '9s'], '9s'), 'suitedTrips');
  const st = table('8s 9c 8d 8h', [{ bet: 100, pp: 10, tp: 10 }]);
  assert.equal(bal(st), 1000 - 120 + 70);
});

test('bets are checked', () => {
  const st = g.newTable('t', info);
  g.sit(st, 0, { id: 'a', name: 'A', balance: 100 });
  g.openBets(st);
  for (const b of [{ bet: 5 }, { bet: 505 }, { bet: 11 }, { bet: 105 }, { bet: -10 }, { bet: 10, pp: 95 }, { bet: 0, pp: 5 }, { bet: '10' }, { bet: 10, tp: 1e9 }, {}]) assert.ok(g.bet(st, 'a', b), JSON.stringify(b));
  assert.equal(g.bet(st, 'a', { bet: 90, pp: 5, tp: 5 }), undefined);
  assert.ok(g.act(st, 'a', 'hit'));
});

test('you cannot act for others, twice, or by prototype names', () => {
  const st = table('Ts 5s 9c 6d 5d 9h', [{ bet: 10 }, { bet: 10 }]);
  assert.ok(g.act(st, 'p1', 'hit'));
  assert.ok(g.act(st, 'p0', 'constructor'));
  assert.ok(g.act(st, 'p0', 'split'));
  assert.equal(g.act(st, 'p0', 'stand'), undefined);
  assert.ok(g.act(st, 'p0', 'stand'));
});

test('the hole card and the shoe stay secret', () => {
  const st = table('Ts 9c 6d 4h');
  const view = g.viewFor(st, 'p0');
  assert.deepEqual(view.dealer, ['9c', null]);
  assert.ok(!('shoe' in view));
  assert.ok(!JSON.stringify([view, st.events]).includes('4h'));
});

test('leaving mid-hand is settled before the seat opens', () => {
  const st = table('Ts 6c 8d Th 9d');
  g.stand_up(st, 'p0');
  assert.ok(st.seats[0]);
  g.act(st, 'p0', 'stand');
  assert.equal(st.ledger.p0, 100);
  g.openBets(st);
  assert.equal(st.seats[0], null);
});

test('basic strategy keeps the house edge near half a percent', () => {
  const st = g.newTable('t', info);
  g.sit(st, 0, { id: 'a', name: 'A', balance: 1e9 });
  const rounds = 60_000;
  for (let i = 0; i < rounds; i++) {
    g.openBets(st);
    g.bet(st, 'a', { bet: 100 });
    g.deal(st);
    if (st.phase === 'insure') g.insure(st, 'a', false);
    for (let can; (can = g.options(st)); ) assert.equal(g.act(st, 'a', advice(st.seats[0].hands[st.turn.h].cards, st.dealer[0], can)), undefined);
    assert.equal(st.phase, 'settle');
    st.events = [];
  }
  const edge = (1e9 - st.seats[0].balance) / (rounds * 100);
  assert.equal(st.ledger.a, st.seats[0].balance - 1e9);
  assert.ok(edge > -0.018 && edge < 0.025, `edge was ${edge}`);
});
