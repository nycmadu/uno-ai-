// Rules and timings that the server and the page both need.
// A card is a two-letter string: rank (A 2-9 T J Q K) then suit (s h d c).

export const SEATS = 5;
export const CHIPS = [5, 25, 100, 500, 1000, 5000];
export const TABLES = {
  main: { name: 'Main Floor', min: 10, max: 500, dealer: 'marco', felt: 'green' },
  jade: { name: 'Jade Room', min: 50, max: 2500, dealer: 'mei', felt: 'blue' },
  salon: { name: 'High Limit Salon', min: 250, max: 10000, dealer: 'dre', felt: 'red' },
};
export const DEALERS = { marco: 'Marco', mei: 'Mei', dre: 'Andre' };
export const SIDE_MIN = 5;
export const sideMax = (table) => Math.floor(table.max / 4);

export const points = (card) => (card[0] === 'A' ? 11 : 'TJQK'.includes(card[0]) ? 10 : Number(card[0]));

export function value(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    total += points(c);
    if (c[0] === 'A') aces++;
  }
  while (total > 21 && aces) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

export const isBlackjack = (hand) => !hand.split && hand.cards.length === 2 && value(hand.cards).total === 21;

// How long the dealer takes over each event, in milliseconds. The page plays
// events at this pace and the server waits for it before starting any clock.
const DURATION = {
  shuffle: 3200, nomore: 900, card: 820, side: 1300, insure: 700, noins: 200, peek: 1500,
  double: 700, split: 1000, bust: 900, surrender: 700, flip: 1100, result: 850, clear: 1300, tip: 0,
};
export const eventMs = (e) => DURATION[e.e] ?? 0;

export const PAIRS = { perfect: ['Perfect pair', 25], coloured: ['Coloured pair', 12], mixed: ['Mixed pair', 6] };
export const PLUS3 = {
  suitedTrips: ['Suited trips', 100], straightFlush: ['Straight flush', 40], trips: ['Three of a kind', 30],
  straight: ['Straight', 10], flush: ['Flush', 5],
};

const red = (c) => 'hd'.includes(c[1]);

export function pairKind([a, b]) {
  if (a[0] !== b[0]) return null;
  if (a[1] === b[1]) return 'perfect';
  return red(a) === red(b) ? 'coloured' : 'mixed';
}

export function plus3Kind([a, b], up) {
  const cards = [a, b, up];
  const flush = cards.every((c) => c[1] === a[1]);
  if (cards.every((c) => c[0] === a[0])) return flush ? 'suitedTrips' : 'trips';
  const n = cards.map((c) => 'A23456789TJQK'.indexOf(c[0]) + 1).sort((x, y) => x - y);
  const run = (n[1] === n[0] + 1 && n[2] === n[1] + 1) || (n[0] === 1 && n[1] === 12 && n[2] === 13);
  if (run) return flush ? 'straightFlush' : 'straight';
  return flush ? 'flush' : null;
}

// Basic strategy for six decks, dealer stands on all 17s, double after split.
export function advice(cards, up, can) {
  const d = points(up);
  const { total, soft } = value(cards);
  if (can.split) {
    const p = points(cards[0]);
    const yes = p === 11 || p === 8 || (p === 9 && d !== 7 && d < 10) || (p === 7 && d <= 7) || (p === 6 && d <= 6)
      || (p === 4 && (d === 5 || d === 6)) || ((p === 2 || p === 3) && d <= 7);
    if (yes) return 'split';
  }
  if (can.surrender && !soft && ((total === 16 && d >= 9) || (total === 15 && d === 10))) return 'surrender';
  if (soft) {
    if (can.double && ((total === 18 && d >= 3 && d <= 6) || (total === 17 && d >= 3 && d <= 6)
      || ((total === 15 || total === 16) && d >= 4 && d <= 6) || ((total === 13 || total === 14) && (d === 5 || d === 6)))) return 'double';
    return total >= 19 || (total === 18 && d <= 8) ? 'stand' : 'hit';
  }
  if (can.double && ((total === 11 && d <= 10) || (total === 10 && d <= 9) || (total === 9 && d >= 3 && d <= 6))) return 'double';
  if (total >= 17) return 'stand';
  if (total >= 13) return d <= 6 ? 'stand' : 'hit';
  if (total === 12) return d >= 4 && d <= 6 ? 'stand' : 'hit';
  return 'hit';
}
