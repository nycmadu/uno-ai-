// Card artwork, painted onto canvases and used as 3D textures.

export const SUITS = [
  { name: 'Red', color: '#e3231b', ink: '#ffffff', path: 'M53 3C58 26 85 38 85 64C85 84 70 97 50 97C30 97 15 84 15 64C15 48 26 40 31 25C38 32 41 38 42 45C49 34 53 20 53 3Z' },
  { name: 'Yellow', color: '#ffc800', ink: '#1a1a1a', path: 'M50 3L91 26.500L91 73.500L50 97L9 73.500L9 26.500Z' },
  { name: 'Green', color: '#2f9e3a', ink: '#ffffff', path: 'M4 64C14 24 46 6 74 22C92 33 92 56 77 61C66 64 58 56 62 47C46 43 39 61 51 73C62 83 82 83 96 75L96 94L4 94Z' },
  { name: 'Blue', color: '#0a62c9', ink: '#ffffff', path: 'M62 5A46 46 0 1 0 95 66A40 40 0 0 1 62 5Z' },
];

export const LABELS = { skip: 'Skip', rev: 'Reverse', '+2': 'Plus two', '+4': 'Wild plus four', wild: 'Wild' };
export const cardName = (c) => (c.s === null ? LABELS[c.v] : `${SUITS[c.s].name} ${LABELS[c.v] ?? c.v}`);

const W = 400;
const H = 600;
const BOLD = 'Figtree, system-ui, sans-serif';
const WHITE = '#ffffff';
const BLACK = '#141414';
const EDGE = 24; // the white border

function canvas(w = W, h = H) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function emblem(g, suit, x, y, size) {
  g.save();
  g.translate(x - size / 2, y - size / 2);
  g.scale(size / 100, size / 100);
  g.fill(new Path2D(SUITS[suit].path));
  g.restore();
}

function text(g, s, x, y, size) {
  g.font = `italic 900 ${size}px ${BOLD}`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const m = g.measureText(s);
  g.fillText(s, x, y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
}

// The "no entry" sign: this player misses a turn.
function skipIcon(g, x, y, r) {
  g.lineWidth = r * 0.34;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.moveTo(x + r * 0.7, y - r * 0.7);
  g.lineTo(x - r * 0.7, y + r * 0.7);
  g.stroke();
}

// Two arrows side by side, pointing opposite ways.
function reverseIcon(g, x, y, r) {
  for (const turn of [0, Math.PI]) {
    g.save();
    g.translate(x, y);
    g.rotate(turn + Math.PI / 5);
    g.beginPath();
    g.moveTo(-r * 0.86, r * 0.85);
    g.lineTo(-r * 0.86, -r * 0.3);
    g.lineTo(-r * 1.2, -r * 0.3);
    g.lineTo(-r * 0.6, -r * 1.15);
    g.lineTo(0, -r * 0.3);
    g.lineTo(-r * 0.34, -r * 0.3);
    g.lineTo(-r * 0.34, r * 0.85);
    g.closePath();
    g.fill();
    g.restore();
  }
}

function icon(g, v, x, y, size) {
  if (v === 'rev') reverseIcon(g, x, y, size * 0.36);
  else if (v === 'skip') skipIcon(g, x, y, size * 0.34);
  else text(g, v, x, y, size);
}

// The icon with a black outline and a hard drop shadow down and to the left.
function chunkyIcon(g, v, x, y, size, fill) {
  const o = size * 0.03;
  g.fillStyle = g.strokeStyle = BLACK;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const dx = Math.cos(a) * o;
    const dy = Math.sin(a) * o;
    for (const k of [0, 0.8, 1.6]) icon(g, v, x + dx - o * k, y + dy + o * k, size);
  }
  g.fillStyle = g.strokeStyle = fill;
  icon(g, v, x, y, size);
}

function base(g, fill) {
  g.fillStyle = WHITE;
  g.fillRect(0, 0, W, H);
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(EDGE, EDGE, W - EDGE * 2, H - EDGE * 2, 30);
  g.fill();
}

// Work inside the big tilted oval in the middle of every card.
function oval(g, draw, scale = 1) {
  g.save();
  g.translate(W / 2, H / 2);
  g.rotate(Math.PI / 7);
  g.beginPath();
  g.ellipse(0, 0, 146 * scale, 236 * scale, 0, 0, 7);
  draw();
  g.restore();
}

function quarters(g, scale) {
  oval(g, () => {
    g.clip();
    // Red and blue on top, yellow and green below.
    [[0, -1, -1], [3, 0, -1], [1, -1, 0], [2, 0, 0]].forEach(([s, x, y]) => {
      g.fillStyle = SUITS[s].color;
      g.fillRect(x * 300, y * 300, 300, 300);
    });
  }, scale);
}

// Small overlapping cards, for +2 and +4.
function miniCards(g, list) {
  for (const [s, x, y] of list) {
    g.save();
    g.translate(W / 2 + x, H / 2 + y);
    g.transform(1, 0, -0.2, 1, 0, 0);
    g.beginPath();
    g.roundRect(-46, -70, 92, 140, 12);
    g.fillStyle = WHITE;
    g.strokeStyle = BLACK;
    g.lineWidth = 6;
    g.fill();
    g.stroke();
    g.beginPath();
    g.roundRect(-36, -60, 72, 120, 7);
    g.fillStyle = SUITS[s].color;
    g.fill();
    g.restore();
  }
}

function bothCorners(g, draw) {
  for (let i = 0; i < 2; i++) {
    draw();
    g.translate(W, H);
    g.rotate(Math.PI);
  }
}

function suitFace(card) {
  const [c, g] = canvas();
  const { color } = SUITS[card.s];
  base(g, color);
  oval(g, () => {
    g.fillStyle = WHITE;
    g.fill();
  });
  if (card.v === '+2') miniCards(g, [[card.s, 34, -40], [card.s, -34, 40]]);
  else chunkyIcon(g, card.v, W / 2, H / 2, card.v.length > 1 ? 250 : 310, color);

  bothCorners(g, () => {
    chunkyIcon(g, card.v, 82, 88, card.v === '+2' ? 78 : 98, WHITE);
    // A small shape per colour, for anyone who cannot tell the colours apart.
    g.fillStyle = SUITS[card.s].ink;
    emblem(g, card.s, 68, 160, 32);
  });
  if (card.v === '6' || card.v === '9') {
    g.fillStyle = BLACK;
    g.fillRect(W / 2 - 66, H / 2 + 126, 124, 16);
  }
  return c;
}

function wildFace(card) {
  const [c, g] = canvas();
  base(g, BLACK);
  if (card.v === '+4') {
    oval(g, () => {
      g.fillStyle = WHITE;
      g.fill();
    });
    miniCards(g, [[3, 34, -74], [2, 78, 0], [0, -70, 4], [1, -30, 76]]);
  } else {
    oval(g, () => {
      g.fillStyle = WHITE;
      g.fill();
    });
    quarters(g, 0.94);
  }
  bothCorners(g, () => {
    if (card.v === '+4') return chunkyIcon(g, '+4', 86, 88, 78, WHITE);
    g.save();
    g.translate(76, 96);
    g.scale(0.2, 0.2);
    g.translate(-W / 2, -H / 2);
    oval(g, () => {
      g.fillStyle = WHITE;
      g.fill();
    }, 1.12);
    quarters(g, 1);
    g.restore();
  });
  return c;
}

export const paintFace = (card) => (card.s === null ? wildFace(card) : suitFace(card));

export function paintBack() {
  const [c, g] = canvas();
  base(g, BLACK);
  oval(g, () => {
    g.fillStyle = WHITE;
    g.fill();
  });
  quarters(g, 0.95);
  g.save();
  g.translate(W / 2, H / 2);
  g.rotate(-Math.PI / 10);
  chunkyIcon(g, 'PILE', 0, -58, 124, WHITE);
  chunkyIcon(g, 'ON!', 0, 58, 124, WHITE);
  g.restore();
  return c;
}
