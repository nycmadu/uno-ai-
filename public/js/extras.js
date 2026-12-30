// Menu extras, emoji reactions and the winner's confetti.
import { SUITS, paintFace } from './cards.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// The server relays a reaction as a position in this list, and knows its length.
export const REACTIONS = ['😂', '😎', '😱', '😡', '😭', '🔥', '👏', '👋'];
const REACTION_NAMES = ['Laughing', 'Cool', 'Shocked', 'Angry', 'Crying', 'Fire', 'Clapping', 'Waving'];

const FELTS = { Green: '#1f5a45', Blue: '#1d4b86', Red: '#8a2323', Purple: '#53307f', Teal: '#12636b', Black: '#2b2d33' };
const feltName = () => {
  const saved = localStorage.getItem('pile-on:felt');
  return Object.hasOwn(FELTS, saved ?? '') ? saved : 'Green';
};
export const feltColor = () => FELTS[feltName()];

const RULES = [
  [{ s: 0, v: '7' }, 'Match the top card', 'Play a card with the same color, number or symbol. Can’t? Draw one.'],
  [{ s: 3, v: 'skip' }, 'Skip', 'The next player misses their turn.'],
  [{ s: 1, v: 'rev' }, 'Reverse', 'Play goes the other way. With two players it works like a skip.'],
  [{ s: 2, v: '+2' }, 'Pile on!', 'Any +2 or +4 can go on another. Whoever can’t add to it takes them all.'],
  [{ s: null, v: 'wild' }, 'Wild', 'Play it any time and pick the color.'],
  [{ s: 0, v: '1' }, 'Last card!', 'Press the button when you have one card left, or get caught and draw 2.'],
];

function el(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (className) e.className = className;
  return e;
}

// An emoji that pops up over a seat, or by the reaction button for your own.
export function burst(emoji, at) {
  const box = $('react-open').getBoundingClientRect();
  const [x, y] = at ?? [box.left + box.width / 2, box.top - 30];
  const e = el('div', emoji, 'burst');
  e.style.left = `${x}px`;
  e.style.top = `${at ? y + 34 : y}px`;
  document.body.append(e);
  const place = 'translate(-50%, -50%)';
  const frames = calm.matches
    ? [{ transform: place, opacity: 1 }, { transform: place, opacity: 1 }]
    : [
      { transform: `${place} scale(.2)`, opacity: 0 },
      { transform: `${place} scale(1.25)`, opacity: 1, offset: 0.15 },
      { transform: `${place} scale(1)`, opacity: 1, offset: 0.7 },
      { transform: `${place} translateY(-40px)`, opacity: 0 },
    ];
  e.animate(frames, { duration: 1900, easing: 'ease-out' }).finished.finally(() => e.remove());
}

export function confetti() {
  if (calm.matches) return;
  for (let i = 0; i < 90; i++) {
    const e = el('div', undefined, 'confetti');
    e.style.left = `${Math.random() * 100}vw`;
    e.style.background = SUITS[i % 4].color;
    document.body.append(e);
    const drift = (Math.random() - 0.5) * 220;
    const spin = (Math.random() - 0.5) * 1800;
    e.animate(
      [{ transform: 'none' }, { transform: `translate(${drift}px, 108vh) rotate(${spin}deg) rotateX(${spin}deg)` }],
      { duration: 2200 + Math.random() * 1800, delay: Math.random() * 700, easing: 'cubic-bezier(.3, .2, .7, 1)', fill: 'backwards' },
    ).finished.finally(() => e.remove());
  }
}

async function showLeaders() {
  $('leaders-list').replaceChildren();
  $('leaders-note').textContent = 'Loading…';
  $('leaders').showModal();
  try {
    const res = await fetch('/api/leaderboard');
    if (!res.ok) throw new Error('failed');
    const { players } = await res.json();
    $('leaders-list').replaceChildren(...players.map((p, i) => {
      const li = el('li');
      li.append(el('b', i + 1), el('span', p.name), el('small', `${p.won} ${p.won === 1 ? 'win' : 'wins'} of ${p.played}`));
      return li;
    }));
    $('leaders-note').textContent = players.length ? '' : 'No wins yet. Sign in and win a game to be first.';
  } catch {
    $('leaders-note').textContent = 'Couldn’t load the list. Try again.';
  }
}

// Needs the card font to be loaded, because it paints real cards.
export function setupMenu(setFelt, react) {
  const fan = [{ s: 0, v: '7' }, { s: 1, v: 'rev' }, { s: null, v: 'wild' }, { s: 2, v: '+2' }, { s: 3, v: '9' }];
  $('fan').replaceChildren(...fan.map((card, i) => {
    const c = paintFace(card);
    c.style.setProperty('--r', `${(i - 2) * 13}deg`);
    c.style.animationDelay = `${i * 70}ms`;
    return c;
  }));

  $('rules-list').replaceChildren(...RULES.map(([card, title, text]) => {
    const row = el('div');
    const picture = paintFace(card);
    picture.setAttribute('aria-hidden', 'true');
    row.append(picture, el('dt', title), el('dd', text));
    return row;
  }));
  $('rules-open').onclick = () => $('rules').showModal();
  $('leaders-open').onclick = showLeaders;

  const felts = Object.entries(FELTS).map(([name, color]) => {
    const b = el('button', name);
    b.type = 'button';
    b.style.setProperty('--c', color);
    b.onclick = () => {
      localStorage.setItem('pile-on:felt', name);
      setFelt(color);
      mark();
    };
    return b;
  });
  const mark = () => felts.forEach((b) => b.setAttribute('aria-pressed', b.textContent === feltName()));
  mark();
  $('felt-list').replaceChildren(...felts);
  $('felt-open').onclick = () => $('felt').showModal();

  for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();

  const open = (yes) => {
    $('react-list').hidden = !yes;
    $('react-open').setAttribute('aria-expanded', yes);
  };
  $('react-open').onclick = () => open($('react-list').hidden);
  $('react-list').replaceChildren(...REACTIONS.map((emoji, i) => {
    const b = el('button', emoji);
    b.type = 'button';
    b.setAttribute('aria-label', REACTION_NAMES[i]);
    b.onclick = () => {
      react(i);
      open(false);
    };
    return b;
  }));
}
