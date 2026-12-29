// Card artwork, painted onto canvases and used as 3D textures.

export const SUITS = [
  { name: 'Ember', color: '#ff4a26', dark: '#d92408', edge: '#6b1002', ink: '#ffffff', path: 'M53 3C58 26 85 38 85 64C85 84 70 97 50 97C30 97 15 84 15 64C15 48 26 40 31 25C38 32 41 38 42 45C49 34 53 20 53 3Z' },
  { name: 'Honey', color: '#ffb81c', dark: '#f28f00', edge: '#6e3a00', ink: '#ffffff', path: 'M50 3L91 26.500L91 73.500L50 97L9 73.500L9 26.500Z' },
  { name: 'Tide', color: '#00b8ae', dark: '#008c91', edge: '#003f47', ink: '#ffffff', path: 'M4 64C14 24 46 6 74 22C92 33 92 56 77 61C66 64 58 56 62 47C46 43 39 61 51 73C62 83 82 83 96 75L96 94L4 94Z' },
  { name: 'Dusk', color: '#9a4dff', dark: '#6a1fe0', edge: '#2c0670', ink: '#ffffff', path: 'M62 5A46 46 0 1 0 95 66A40 40 0 0 1 62 5Z' },
];

export const LABELS = { skip: 'Skip', rev: 'Reverse', '+2': 'Plus two', '+4': 'Wild plus four', wild: 'Wild' };
export const cardName = (c) => (c.s === null ? LABELS[c.v] : `${SUITS[c.s].name} ${LABELS[c.v] ?? c.v}`);

const W = 400;
const H = 600;
const BOLD = 'Figtree, system-ui, sans-serif';
const CREAM = '#f3e6cb';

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
  g.font = `900 ${size}px ${BOLD}`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const m = g.measureText(s);
  g.fillText(s, x, y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
}

function arrow(g, x, y, angle, size) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.beginPath();
  g.moveTo(size, 0);
  g.lineTo(-size * 0.6, -size * 0.85);
  g.lineTo(-size * 0.6, size * 0.85);
  g.closePath();
  g.fill();
  g.restore();
}

function reverseIcon(g, x, y, r) {
  g.lineWidth = r * 0.24;
  g.lineCap = 'butt';
  for (const a of [0, Math.PI]) {
    g.beginPath();
    g.arc(x, y, r, a + 0.35, a + Math.PI - 0.35);
    g.stroke();
    const e = a + Math.PI - 0.35;
    arrow(g, x + Math.cos(e) * r, y + Math.sin(e) * r, e + Math.PI / 2, r * 0.38);
  }
}

// An arrow hopping over the player who misses a turn.
function skipIcon(g, x, y, r) {
  g.lineWidth = r * 0.24;
  g.lineCap = 'round';
  g.beginPath();
  g.arc(x, y + r * 0.35, r, Math.PI, Math.PI * 1.9);
  g.stroke();
  arrow(g, x + r * 0.97, y + r * 0.2, Math.PI * 0.45, r * 0.38);
  g.beginPath();
  g.arc(x, y + r * 0.45, r * 0.3, 0, 7);
  g.fill();
}

function icon(g, v, x, y, size) {
  if (v === 'rev') reverseIcon(g, x, y, size * 0.36);
  else if (v === 'skip') skipIcon(g, x, y, size * 0.36);
  else text(g, v, x, y, size);
}

// The same icon with a thick dark outline and a drop, so it pops off the card.
function chunkyIcon(g, v, x, y, size, suit) {
  const o = size * 0.045;
  g.fillStyle = g.strokeStyle = suit.edge;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    icon(g, v, x + Math.cos(a) * o, y + Math.sin(a) * o, size);
    icon(g, v, x + Math.cos(a) * o + o * 0.9, y + Math.sin(a) * o + o * 1.3, size);
  }
  g.fillStyle = g.strokeStyle = suit.ink;
  icon(g, v, x, y, size);
}

// Fine paper grain so large flat areas do not look like plastic.
function grain(g, w, h, strength) {
  const img = g.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * strength;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}

function frame(g, ink) {
  g.strokeStyle = ink;
  g.globalAlpha = 0.75;
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(17, 17, W - 34, H - 34, 24);
  g.stroke();
  g.globalAlpha = 0.35;
  g.lineWidth = 1.5;
  g.beginPath();
  g.roundRect(25, 25, W - 50, H - 50, 18);
  g.stroke();
  g.globalAlpha = 1;
}

// Engraved sunburst lines behind the centre medallion.
function rays(g, ink) {
  g.strokeStyle = ink;
  g.globalAlpha = 0.13;
  g.lineWidth = 2;
  g.save();
  g.beginPath();
  g.roundRect(25, 25, W - 50, H - 50, 18);
  g.clip();
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 2;
    g.beginPath();
    g.moveTo(W / 2 + Math.cos(a) * 128, H / 2 + Math.sin(a) * 128);
    g.lineTo(W / 2 + Math.cos(a) * 420, H / 2 + Math.sin(a) * 420);
    g.stroke();
  }
  g.restore();
  g.globalAlpha = 1;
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
  const suit = SUITS[card.s];
  const bg = g.createRadialGradient(W / 2, H * 0.42, 40, W / 2, H / 2, 400);
  bg.addColorStop(0, suit.color);
  bg.addColorStop(1, suit.dark);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  rays(g, suit.ink);
  frame(g, suit.ink);

  // Centre: the suit emblem as a pale seal, with the value cut into it.
  g.fillStyle = suit.edge;
  g.globalAlpha = 0.3;
  emblem(g, card.s, W / 2 + 6, H / 2 + 10, 330);
  g.globalAlpha = 0.38;
  g.fillStyle = suit.ink;
  emblem(g, card.s, W / 2, H / 2, 330);
  g.globalAlpha = 1;
  chunkyIcon(g, card.v, W / 2, H / 2 + (card.s === 0 ? 18 : 0), card.v === '+2' ? 200 : 260, suit);

  bothCorners(g, () => {
    chunkyIcon(g, card.v, 76, 78, card.v === '+2' ? 76 : 96, suit);
    g.fillStyle = suit.ink;
    emblem(g, card.s, 74, 150, 42);
  });
  if (card.v === '6' || card.v === '9') {
    g.fillStyle = suit.edge;
    g.fillRect(W / 2 - 58, H / 2 + 128, 122, 20);
    g.fillStyle = suit.ink;
    g.fillRect(W / 2 - 52, H / 2 + 132, 104, 9);
  }
  grain(g, W, H, 6);
  return c;
}

const DIAMOND = [[0, -1], [1, 0], [0, 1], [-1, 0]];

function wildFace(card) {
  const [c, g] = canvas();
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#23262f');
  bg.addColorStop(1, '#0d0f14');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  rays(g, CREAM);
  frame(g, CREAM);
  DIAMOND.forEach(([x, y], s) => {
    g.fillStyle = SUITS[s].color;
    const cx = W / 2 + x * 82;
    const cy = H / 2 + y * 82;
    g.save();
    g.translate(cx, cy);
    g.rotate(Math.PI / 4);
    g.beginPath();
    g.roundRect(-53, -53, 106, 106, 14);
    g.fill();
    g.restore();
    g.fillStyle = SUITS[s].ink;
    emblem(g, s, cx, cy, 62);
  });
  bothCorners(g, () => {
    g.fillStyle = CREAM;
    if (card.v === '+4') text(g, '+4', 74, 78, 76);
    else DIAMOND.forEach(([x, y], s) => {
      g.fillStyle = SUITS[s].color;
      emblem(g, s, 74 + x * 21, 78 + y * 21, 26);
    });
  });
  if (card.v === '+4') {
    g.fillStyle = '#0d0f14';
    g.beginPath();
    g.arc(W / 2, H / 2, 70, 0, 7);
    g.fill();
    g.strokeStyle = CREAM;
    g.lineWidth = 3;
    g.stroke();
    g.fillStyle = CREAM;
    text(g, '+4', W / 2 - 3, H / 2, 88);
  }
  grain(g, W, H, 9);
  return c;
}

export const paintFace = (card) => (card.s === null ? wildFace(card) : suitFace(card));

export function paintBack() {
  const [c, g] = canvas();
  g.fillStyle = '#16243f';
  g.fillRect(0, 0, W, H);
  g.save();
  g.beginPath();
  g.roundRect(34, 34, W - 68, H - 68, 16);
  g.clip();
  g.strokeStyle = '#d9b871';
  g.globalAlpha = 0.5;
  g.lineWidth = 2;
  // Overlapping rings, like the engraving on a proper deck.
  for (let y = 0; y <= H; y += 33) for (let x = 0; x <= W; x += 33) {
    g.beginPath();
    g.arc(x + 2, y + 3, 24, 0, 7);
    g.stroke();
  }
  g.restore();
  g.fillStyle = '#16243f';
  g.strokeStyle = '#d9b871';
  g.lineWidth = 4;
  g.save();
  g.translate(W / 2, H / 2);
  g.rotate(Math.PI / 4);
  g.beginPath();
  g.roundRect(-92, -92, 184, 184, 20);
  g.fill();
  g.stroke();
  g.restore();
  g.fillStyle = '#e6c884';
  DIAMOND.forEach(([x, y], s) => emblem(g, s, W / 2 + x * 58, H / 2 + y * 58, 50));
  g.lineWidth = 5;
  g.beginPath();
  g.roundRect(26, 26, W - 52, H - 52, 20);
  g.stroke();
  grain(g, W, H, 9);
  return c;
}
