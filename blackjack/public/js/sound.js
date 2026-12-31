// Everything you hear: the room, the band, the dealer's voice, cards and chips.

let ctx;
let master;
let bus;
let voices;
let voice;
let meter;
const buffers = new Map();
const saved = (k, d) => localStorage.getItem(`gotham:${k}`) ?? d;
const on = { sound: saved('sound', '1') === '1', music: saved('music', '1') === '1' };

export const isOn = (what) => on[what];

export function toggle(what) {
  on[what] = !on[what];
  localStorage.setItem(`gotham:${what}`, on[what] ? '1' : '0');
  if (ctx) levels();
  return on[what];
}

function levels() {
  master.gain.setTargetAtTime(on.sound ? 1 : 0, ctx.currentTime, 0.08);
  bus.jazz.gain.setTargetAtTime(on.music ? 0.2 : 0, ctx.currentTime, 0.3);
}

async function fetchBuffer(url) {
  if (!buffers.has(url)) buffers.set(url, fetch(url).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)));
  return buffers.get(url);
}

// Call from a click: browsers only allow sound after one.
export async function start(dealer) {
  if (!ctx) {
    ctx = new AudioContext();
    master = new GainNode(ctx, { gain: 0 });
    const squash = new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 4 });
    master.connect(squash).connect(ctx.destination);
    bus = {};
    for (const [k, gain] of [['room', 0.42], ['jazz', 0.2], ['voice', 1.05], ['fx', 0.9]]) {
      bus[k] = new GainNode(ctx, { gain });
      bus[k].connect(master);
    }
    meter = new AnalyserNode(ctx, { fftSize: 512 });
    bus.voice.connect(meter);
    levels();
    for (const k of ['room', 'jazz']) {
      fetchBuffer(`audio/${k}.mp3`).then((buffer) => {
        // The files carry 0.2 s of overlap at each end, so the loop is seamless.
        const loop = new AudioBufferSourceNode(ctx, { buffer, loop: true, loopStart: 0.15, loopEnd: buffer.duration - (buffer.duration % 0.01) - 0.25 });
        loop.loopEnd = 0.15 + LOOPS[k];
        loop.connect(bus[k]);
        loop.start();
      }).catch(() => {});
    }
  }
  if (ctx.state === 'suspended') ctx.resume();
  voices ??= fetch('audio/lines.json').then((r) => r.json());
  voice = { lines: (await voices)[dealer], buffer: null };
  voice.buffer = await fetchBuffer(`audio/${dealer}.mp3`).catch(() => null);
}

const LOOPS = { room: 36, jazz: 36.923 };
export const stopRoom = () => ctx?.suspend();

let speaking = null;
// Say a line; a new line waits for the last one unless it is worth less.
export function say(key) {
  const at = voice?.lines?.[key];
  if (!at || !voice.buffer || !ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  if (speaking && speaking.until > now + 0.9) return; // too far behind to be useful
  const when = Math.max(now, speaking?.until ?? 0);
  const src = new AudioBufferSourceNode(ctx, { buffer: voice.buffer });
  src.connect(bus.voice);
  src.start(when, at[0], at[1]);
  speaking = { until: when + at[1] + 0.06 };
  // Dip the band while the dealer talks.
  bus.jazz.gain.setTargetAtTime(on.music ? 0.09 : 0, when, 0.08);
  bus.jazz.gain.setTargetAtTime(on.music ? 0.2 : 0, when + at[1], 0.5);
}

const wave = new Float32Array(512);
export function level() {
  if (!meter || !speaking || ctx.currentTime > speaking.until) return 0;
  meter.getFloatTimeDomainData(wave);
  let sum = 0;
  for (const v of wave) sum += v * v;
  return Math.min(1, Math.sqrt(sum / wave.length) * 6);
}

function hiss(at, { from, to, dur, gain, q = 0.9 }) {
  const n = Math.floor(ctx.sampleRate * dur);
  const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buffer.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.sin((i / n) * Math.PI) ** 0.7 * (1 - i / n);
  const src = new AudioBufferSourceNode(ctx, { buffer });
  const f = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: from, Q: q });
  f.frequency.exponentialRampToValueAtTime(to, at + dur);
  src.connect(f).connect(new GainNode(ctx, { gain })).connect(bus.fx);
  src.start(at);
}

function ring(at, freq, dur, gain, type = 'sine') {
  const o = new OscillatorNode(ctx, { type, frequency: freq });
  const g = new GainNode(ctx, { gain: 0 });
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.0015);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(bus.fx);
  o.start(at);
  o.stop(at + dur);
}

function clack(at, gain = 1) {
  const k = 0.94 + Math.random() * 0.12;
  ring(at, 2350 * k, 0.05, 0.1 * gain);
  ring(at, 3920 * k, 0.04, 0.12 * gain);
  ring(at, 6180 * k, 0.028, 0.08 * gain);
  hiss(at, { from: 5200, to: 3000, dur: 0.018, gain: 0.35 * gain });
}

const FX = {
  slide: (t) => hiss(t, { from: 5200, to: 2200, dur: 0.17, gain: 0.34 }),
  land: (t) => (hiss(t, { from: 1500, to: 500, dur: 0.05, gain: 0.5 }), hiss(t, { from: 6500, to: 3500, dur: 0.03, gain: 0.2 })),
  flip: (t) => (hiss(t, { from: 3500, to: 6500, dur: 0.07, gain: 0.32 }), hiss(t + 0.1, { from: 1700, to: 600, dur: 0.05, gain: 0.55 })),
  riffle: (t) => {
    for (let i = 0; i < 16; i++) hiss(t + i * 0.016, { from: 4200, to: 2600, dur: 0.02, gain: 0.22 });
  },
  sweep: (t) => hiss(t, { from: 1800, to: 3400, dur: 0.5, gain: 0.26 }),
  chip: (t, n = 1) => {
    for (let i = 0; i < Math.min(n, 7); i++) clack(t + i * 0.045 + Math.random() * 0.012, 0.6 + Math.random() * 0.4);
  },
  rake: (t) => {
    hiss(t, { from: 900, to: 1500, dur: 0.35, gain: 0.25 });
    for (let i = 0; i < 6; i++) clack(t + 0.25 + i * 0.04, 0.45);
  },
  turn: (t) => (ring(t, 660, 0.5, 0.05), ring(t + 0.09, 990, 0.7, 0.05)),
  tick: (t) => ring(t, 1500, 0.04, 0.05),
  win: (t) => [523, 659, 784, 1047].forEach((f, i) => (ring(t + i * 0.08, f, 0.9, 0.055), ring(t + i * 0.08, f * 2, 0.6, 0.02))),
  big: (t) => [523, 659, 784, 1047, 1319, 1568, 2093].forEach((f, i) => (ring(t + i * 0.075, f, 1.4, 0.06), ring(t + i * 0.075, f * 1.5, 1, 0.025))),
};

export function fx(name, ...a) {
  if (ctx?.state === 'running' && on.sound) FX[name](ctx.currentTime + 0.005, ...a);
}
