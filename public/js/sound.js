// Small synthesised table sounds, so there are no audio files to load.

let ctx;
let muted = localStorage.getItem('pile-on:muted') === '1';

export const isMuted = () => muted;
export function toggleMute() {
  muted = !muted;
  localStorage.setItem('pile-on:muted', muted ? '1' : '0');
  return muted;
}

// Browsers only allow audio after the player has interacted with the page.
addEventListener('pointerdown', () => {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume();
});

function swish(at, freq, dur, gain) {
  const n = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
  const src = new AudioBufferSourceNode(ctx, { buffer: buf });
  const filter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: freq, Q: 0.8 });
  const vol = new GainNode(ctx, { gain });
  src.connect(filter).connect(vol).connect(ctx.destination);
  src.start(at);
}

function tone(at, freq, dur, gain) {
  const osc = new OscillatorNode(ctx, { type: 'triangle', frequency: freq });
  const vol = new GainNode(ctx, { gain: 0 });
  vol.gain.setValueAtTime(0, at);
  vol.gain.linearRampToValueAtTime(gain, at + 0.01);
  vol.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(vol).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + dur);
}

const SOUNDS = {
  play: (t) => (swish(t, 2600, 0.1, 0.25), swish(t + 0.32, 700, 0.09, 0.9)),
  draw: (t, n = 1) => {
    for (let i = 0; i < Math.min(n, 12); i++) swish(t + i * 0.09, 3200, 0.09, 0.35);
  },
  turn: (t) => (tone(t, 587, 0.25, 0.1), tone(t + 0.11, 880, 0.35, 0.1)),
  tick: (t) => tone(t, 1200, 0.06, 0.08),
  alert: (t) => (tone(t, 330, 0.18, 0.14), tone(t + 0.12, 247, 0.3, 0.14)),
  win: (t) => [523, 659, 784, 1047].forEach((f, i) => tone(t + i * 0.12, f, 0.6, 0.12)),
};

export function sound(name, ...args) {
  if (ctx && !muted) SOUNDS[name](ctx.currentTime, ...args);
}
