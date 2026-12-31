// The rules an admin can change. The server, the admin page and "How to play"
// all read this one file, so they can never disagree.

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Each option: the values it may have, and how the admin page names them.
// The first line of `choices` that matches DEFAULTS is the normal game.
export const OPTIONS = {
  handSize: { label: 'Starting cards', choices: [3, 4, 5, 6, 7, 8, 9, 10].map((n) => [n, plural(n, 'card')]) },
  stacking: { label: 'Stacking +2 and +4', choices: [['any', 'Any on any'], ['same', 'Only +2 on +2, +4 on +4'], ['off', 'No stacking']] },
  drawing: { label: 'When you draw', choices: [['one', 'Draw 1 card'], ['until', 'Until you can play']] },
  jumpIn: { label: 'Jump in with an identical card', choices: [[false, 'Off'], [true, 'On']] },
  caught: { label: 'Caught not calling last card', choices: [1, 2, 3, 4].map((n) => [n, `Draw ${n}`]) },
  turnSeconds: { label: 'Time per turn', choices: [10, 15, 20, 30, 60].map((n) => [n, `${n} seconds`]) },
  roundMinutes: { label: 'Round length', choices: [[3, '3 minutes'], [5, '5 minutes'], [10, '10 minutes'], [15, '15 minutes'], [0, 'No limit']] },
};

// What a number card can be made to do when it is played.
export const EFFECTS = {
  none: ['Nothing special', ''],
  swap: ['Swap hands', 'You swap hands with whoever else has the fewest cards.'],
  pass: ['Pass all hands', 'Everyone passes their hand to the next player.'],
  others: ['Everyone else draws 1', 'Every other player draws a card.'],
  next: ['Next player draws 1', 'The next player draws a card, then takes their turn.'],
  skip: ['Skip', 'The next player misses their turn.'],
  reverse: ['Reverse', 'Play goes the other way. With two players it works like a skip.'],
  again: ['Play again', 'You take another turn.'],
};
export const NUMBERS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

export const DEFAULTS = {
  handSize: 7, stacking: 'any', drawing: 'one', jumpIn: false, caught: 2, turnSeconds: 20, roundMinutes: 5,
  cards: Object.fromEntries(NUMBERS.map((n) => [n, 'none'])),
};

// Anything missing or not on offer falls back to the normal game.
export function cleanRules(raw) {
  const out = {};
  for (const [key, { choices }] of Object.entries(OPTIONS)) {
    out[key] = choices.some(([value]) => value === raw?.[key]) ? raw[key] : DEFAULTS[key];
  }
  out.cards = Object.fromEntries(NUMBERS.map((n) => {
    const effect = raw?.cards?.[n];
    return [n, typeof effect === 'string' && Object.hasOwn(EFFECTS, effect) ? effect : 'none'];
  }));
  return out;
}

// "How to play", as rows of { card, title, text, custom }.
export function describeRules(r) {
  const changed = (...keys) => keys.some((k) => r[k] !== DEFAULTS[k]);
  const stack = {
    any: 'Any +2 or +4 can go on another. Whoever can’t add to it takes them all.',
    same: 'A +2 can go on a +2, and a +4 on a +4. Whoever can’t add to it takes them all.',
    off: 'The next player takes the cards and misses their turn. No stacking.',
  }[r.stacking];
  const rows = [
    { card: { s: 0, v: '7' }, title: 'Match the top card', custom: changed('handSize', 'drawing'),
      text: `Start with ${plural(r.handSize, 'card')}. Play one with the same color, number or symbol. ${r.drawing === 'until' ? 'Can’t? Draw until you can.' : 'Can’t? Draw one.'}` },
    ...NUMBERS.filter((n) => r.cards[n] !== 'none').map((n, i) => ({
      card: { s: i % 4, v: n }, title: `${n}: ${EFFECTS[r.cards[n]][0]}`, text: EFFECTS[r.cards[n]][1], custom: true,
    })),
    { card: { s: 3, v: 'skip' }, title: 'Skip', text: EFFECTS.skip[1] },
    { card: { s: 1, v: 'rev' }, title: 'Reverse', text: EFFECTS.reverse[1] },
    { card: { s: 2, v: '+2' }, title: r.stacking === 'off' ? '+2 and +4' : 'Pile on!', text: stack, custom: changed('stacking') },
    { card: { s: null, v: 'wild' }, title: 'Wild', text: 'Play it any time and pick the color.' },
    { card: { s: 0, v: '1' }, title: 'Last card!', custom: changed('caught'),
      text: `Press the button when you have one card left, or get caught and draw ${r.caught}.` },
  ];
  if (r.jumpIn) rows.push({ card: { s: 3, v: '5' }, title: 'Jump in', text: 'Got the exact same card as the top one? Play it even when it’s not your turn.', custom: true });
  rows.push({ card: null, title: 'The clock', custom: changed('turnSeconds', 'roundMinutes'),
    text: `You have ${r.turnSeconds} seconds a turn. ${r.roundMinutes ? `After ${r.roundMinutes} minutes, the fewest cards wins.` : 'Rounds have no time limit.'}` });
  return rows;
}
