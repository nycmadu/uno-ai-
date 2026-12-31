import { Table } from './table.js';
import { SUITS, cardName } from './cards.js';
import { Connection, createRoom } from './net.js';
import { refreshAccount, setupAccount } from './account.js';
import { REACTIONS, burst, confetti, currentRules, feltColor, setupMenu, showRules } from './extras.js';
import { EFFECTS } from './rules.js';
import { sound, isMuted, toggleMute } from './sound.js';

const $ = (id) => document.getElementById(id);

let table;
let conn = null;
let view = null;
let deadline = 0;
let roundEnd = 0;
let lastTick = 0;

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function suitIcon(s) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', SUITS[s].path);
  p.setAttribute('fill', 'currentColor');
  svg.append(p);
  return svg;
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2400);
}

const nameOf = (id) => (id === view.you ? 'You' : view.players.find((p) => p.id === id)?.name ?? 'Someone');

// ---------- Joining ----------

const invited = new URLSearchParams(location.search).get('room');

function updateGo() {
  $('go').textContent = $('code').value.trim() ? 'Join room' : 'Create a room';
}

function showHome(error = '') {
  conn = view = null;
  deadline = roundEnd = 0;
  clearTimeout(render.over);
  if ($('suits').open) $('suits').close();
  table.clear();
  for (const id of ['lobby', 'over', 'hud', 'bar', 'stack', 'offline']) $(id).hidden = true;
  $('seats').replaceChildren();
  $('hand-buttons').replaceChildren();
  $('react').hidden = true;
  $('home').hidden = false;
  $('home-error').textContent = error;
  setBusy(false);
  updateGo();
  setTimeout(refreshAccount, 400); // a round just left takes a moment to be saved
}

const rivals = () => Number(document.querySelector('[name=rivals]:checked').value);

function connect(code, name, solo = null) {
  history.replaceState(null, '', `?room=${code}`);
  conn = new Connection(code, name, {
    onState: (next) => {
      render(next);
      // Playing alone: seat the AI players and deal straight away.
      if (solo && next.phase === 'lobby') {
        for (let i = 0; i < rivals(); i++) conn.send({ t: 'addBot', level: solo });
        conn.send({ t: 'start' });
      }
      solo = null;
    },
    onReact: ({ by, e }) => {
      if (view) burst(REACTIONS[e], by === view.you ? null : table.seatScreen(by));
    },
    onError: toast,
    onStatus: (ok) => ($('offline').hidden = ok),
    onEnd: (why) => {
      if (why === 'gone') history.replaceState(null, '', '/');
      showHome({
        gone: 'That room doesn’t exist any more. Check the code, or create a new one.',
        full: 'That room is full (8 players).',
        elsewhere: 'You opened this game in another tab.',
      }[why]);
    },
  });
}

function setBusy(busy) {
  for (const b of $('home').querySelectorAll('button')) b.disabled = busy;
}

async function enter(code, solo) {
  const name = $('name').value.trim() || (solo ? 'Player' : '');
  if (!name) return $('name').focus();
  if (code && !/^[A-Z0-9]{5}$/.test(code)) {
    $('home-error').textContent = 'Room codes are 5 letters and numbers.';
    return;
  }
  if (name !== 'Player') localStorage.setItem('pile-on:name', name);
  $('home-error').textContent = '';
  setBusy(true);
  try {
    code ||= await createRoom();
    connect(code, name, solo);
  } catch {
    $('home-error').textContent = 'Couldn’t reach the server. Try again.';
    setBusy(false);
  }
}
$('home-form').addEventListener('submit', (e) => {
  e.preventDefault();
  enter($('code').value.trim().toUpperCase());
});
for (const b of document.querySelectorAll('[data-solo]')) b.onclick = () => enter('', b.dataset.solo);
for (const b of document.querySelectorAll('[data-bot]')) b.onclick = () => conn.send({ t: 'addBot', level: b.dataset.bot });
$('code').addEventListener('input', updateGo);

async function copyInvite() {
  const link = `${location.origin}/?room=${view.code}`;
  try {
    await navigator.clipboard.writeText(link);
    toast('Invite link copied');
  } catch {
    prompt('Copy this link:', link);
  }
}

// ---------- Rendering ----------

function playerList(list, note) {
  list.replaceChildren(...view.players.map((p) => {
    const li = el('li', p.online ? '' : 'off');
    li.append(el('span', '', p.name + (p.id === view.you ? ' (you)' : '')), el('small', '', note(p)));
    if (p.bot && view.phase === 'lobby' && view.host === view.you) {
      const b = el('button', '', 'Remove');
      b.type = 'button';
      b.setAttribute('aria-label', `Remove ${p.name}`);
      b.onclick = () => conn.send({ t: 'removeBot', id: p.id });
      li.append(b);
    }
    return li;
  }));
}

const winsText = (n) => (n ? `${n} ${n === 1 ? 'win' : 'wins'}` : '');

function render(next) {
  const prev = view;
  view = next;
  deadline = view.remaining === null ? 0 : performance.now() + view.remaining;
  roundEnd = view.roundLeft === null ? 0 : performance.now() + view.roundLeft;
  const playing = view.phase === 'play';
  const isHost = view.host === view.you;
  const online = view.players.filter((p) => p.online).length;

  $('home').hidden = true;
  $('bar').hidden = view.phase === 'lobby';
  $('invite').textContent = `Invite: ${view.code}`;

  $('lobby').hidden = view.phase !== 'lobby';
  $('lobby-code').textContent = view.code;
  playerList($('lobby-players'), (p) => (p.bot ? `AI, ${p.bot}` : p.id === view.host ? 'host' : p.online ? '' : 'away'));
  $('add-bots').hidden = !isHost || view.players.length >= 8;
  $('start').hidden = $('again').hidden = !isHost;
  $('start').disabled = $('again').disabled = online < 2;
  const waiting = online < 2 ? isHost ? 'Invite a friend or add an AI player.' : 'Waiting for another player.' : isHost ? '' : `Waiting for ${nameOf(view.host)} to deal.`;
  $('lobby-hint').textContent = $('over-hint').textContent = waiting;

  table.setView(view);
  announce(prev);

  clearTimeout(render.over);
  if (view.phase !== 'over') $('over').hidden = true;
  else {
    $('over-title').textContent = view.winner === view.you ? 'You win!' : `${nameOf(view.winner)} wins!`;
    playerList($('over-players'), (p) => [p.count ? `${p.count} left` : '', winsText(p.wins)].filter(Boolean).join(' · '));
    // Let the winning card land first.
    if ($('over').hidden) {
      render.over = setTimeout(() => {
        $('over').hidden = false;
        if (view?.winner === view?.you && prev?.phase === 'play') confetti();
      }, 900);
    }
  }

  $('react').hidden = view.phase === 'lobby';
  $('hud').hidden = !playing;
  if (playing) renderHud();
  renderSeats();
  renderHandButtons();
  if ($('suits').open && !view.playable.includes(pendingWild)) $('suits').close();
}

function renderHud() {
  const mine = view.turn === view.you;
  const watching = !view.order.includes(view.you);
  let text;
  if (mine && view.pending) text = view.playable.length ? `Stack a card, or take ${view.pending}` : `Nothing to stack, take ${view.pending}`;
  else if (mine && view.drawn !== null) text = 'Play the card you drew?';
  else if (mine) text = 'Your turn';
  else text = `${nameOf(view.turn)}’s turn`;
  if (watching) text += ' · you’re in next round';

  const icon = suitIcon(view.color);
  icon.style.color = `color-mix(in srgb, ${SUITS[view.color].color} 72%, white)`;
  $('status').replaceChildren(icon, el('span', '', `${SUITS[view.color].name} · ${text}`));
  $('draw').hidden = !mine || view.drawn !== null;
  $('draw').textContent = view.pending ? `Take ${view.pending}` : 'Draw';
  $('pass').hidden = view.drawn === null;
  $('call').hidden = !view.canCall;
}

function renderSeats() {
  const seats = [...table.opponents.keys()].map((id) => {
    const p = view.players.find((q) => q.id === id);
    const seat = el('div', 'seat');
    seat.dataset.id = id;
    seat.classList.toggle('turn', view.turn === id);
    seat.classList.toggle('off', !p.online);
    seat.classList.toggle('called', p.called && p.count === 1);
    const count = el('span', 'count', p.count);
    count.title = `${p.count} cards`;
    seat.append(el('span', 'who', p.name), count);
    if (view.turn === id) seat.append(el('span', 'clock'));
    if (view.exposed === id && view.order.includes(view.you)) {
      const b = el('button', '', 'Catch!');
      b.type = 'button';
      b.onclick = () => conn.send({ t: 'catch' });
      // They get a moment to call it themselves first.
      b.hidden = view.catchIn > 0;
      setTimeout(() => {
        b.hidden = false;
        if (view && b.isConnected) placeLabels();
      }, view.catchIn);
      seat.append(b);
    }
    return seat;
  });
  $('seats').replaceChildren(...seats);

  const stack = $('stack');
  const label = `+${view.pending}`;
  if (view.pending && stack.textContent !== label) {
    stack.classList.remove('bump');
    void stack.offsetWidth; // restart the animation
    stack.classList.add('bump');
  }
  stack.hidden = !view.pending;
  stack.textContent = label;
  placeLabels();
}

function placeLabels() {
  const clamp = (v, max) => Math.max(6, Math.min(v, max - 6));
  for (const seat of $('seats').children) {
    const at = table.seatScreen(seat.dataset.id);
    if (!at) continue;
    const x = clamp(at[0] - seat.offsetWidth / 2, innerWidth - seat.offsetWidth);
    const y = Math.max(60, at[1] - seat.offsetHeight / 2);
    seat.style.transform = `translate(${x}px, ${y}px)`;
  }
  const [x, y] = table.pileScreen();
  $('stack').style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
  document.documentElement.style.setProperty('--hand', `${table.handTop()}px`);
}

function renderHandButtons() {
  const focused = document.activeElement?.dataset?.card;
  const box = $('hand-buttons');
  box.replaceChildren(...table.handOrder.map((id) => {
    const card = view.hand.find((c) => c.id === id);
    const b = el('button', '', cardName(card));
    b.type = 'button';
    b.dataset.card = id;
    b.disabled = !view.playable.includes(id);
    b.onfocus = () => table.setHover(id);
    b.onblur = () => table.setHover(null);
    b.onclick = () => chooseCard(id);
    return b;
  }));
  if (focused) (box.querySelector(`[data-card="${focused}"]:enabled`) ?? box.querySelector(':enabled'))?.focus();
}

function effectText(e) {
  const by = nameOf(e.by);
  const who = e.who && (e.who === view.you ? 'you' : nameOf(e.who));
  return {
    swap: `${by} swapped hands with ${who}`,
    pass: 'Everyone passed their hand along',
    others: `${by} made everyone else draw`,
    next: `${by} made ${who} draw`,
    skip: `${by} skipped ${who}`,
    reverse: 'Direction reversed',
    again: `${by} ${e.by === view.you ? 'go' : 'goes'} again`,
  }[e.effect] ?? EFFECTS[e.effect]?.[0] ?? '';
}

function announce(prev) {
  for (const e of view.events) {
    const you = (id) => id === view.you;
    if (e.t === 'deal') sound('draw', 7);
    else if (e.t === 'play') {
      sound('play');
      if (e.card.s === null) toast(`${nameOf(e.by)} chose ${SUITS[e.color].name}`);
    } else if (e.t === 'draw') {
      sound('draw', e.n);
      if (e.penalty) toast(`${nameOf(e.by)} took ${e.n} cards`);
    } else if (e.t === 'jump') toast(`${nameOf(e.by)} jumped in!`);
    else if (e.t === 'effect') toast(effectText(e));
    else if (e.t === 'skip') toast(you(e.who) ? 'You were skipped' : `${nameOf(e.who)} was skipped`);
    else if (e.t === 'reverse' && view.order.length > 2) toast('Direction reversed');
    else if (e.t === 'call') {
      sound('alert');
      toast(you(e.by) ? 'You called last card!' : `${nameOf(e.by)}: last card!`);
    } else if (e.t === 'caught') {
      sound('alert');
      toast(`${nameOf(e.by)} caught ${you(e.who) ? 'you' : nameOf(e.who)}: +${e.n} cards`);
    } else if (e.t === 'left') toast(`${e.name} left`);
    else if (e.t === 'time') toast('Time’s up! Fewest cards wins');
    else if (e.t === 'win') sound('win');
  }
  if (view.turn === view.you && prev?.turn !== view.you) sound('turn');
}

// ---------- Playing ----------

let pendingWild = null;

function chooseCard(id) {
  if (view?.phase !== 'play') return;
  if (view.turn !== view.you && !view.playable.includes(id)) return toast(`It’s ${nameOf(view.turn)}’s turn`);
  if (!view.playable.includes(id)) {
    if (view.pending) return toast({ any: 'Only a +2 or +4 can go on that', same: 'Only the same draw card can go on that', off: 'No stacking: take the cards' }[view.rules.stacking]);
    return toast(view.drawn !== null ? 'Play the card you drew, or keep it' : 'That card doesn’t match');
  }
  if (view.hand.find((c) => c.id === id).s !== null) return conn.send({ t: 'play', card: id });
  pendingWild = id;
  $('suits').showModal();
}

SUITS.forEach((suit, s) => {
  const b = el('button');
  b.type = 'button';
  b.style.setProperty('--c', suit.color);
  b.style.setProperty('--i', suit.ink);
  b.append(suitIcon(s), el('span', '', suit.name));
  b.onclick = () => {
    $('suits').close();
    conn.send({ t: 'play', card: pendingWild, color: s });
  };
  $('suit-buttons').append(b);
});
$('suits-cancel').onclick = () => $('suits').close();

function drawCard() {
  if (view?.phase === 'play' && view.turn === view.you && view.drawn === null) conn.send({ t: 'draw' });
}

$('draw').onclick = drawCard;
$('pass').onclick = () => conn.send({ t: 'pass' });
$('call').onclick = () => conn.send({ t: 'call' });
$('start').onclick = $('again').onclick = () => conn.send({ t: 'start' });
$('rules-now').onclick = () => showRules(view.rules);
$('lobby-rules').onclick = async () => showRules(await currentRules());
$('copy').onclick = $('invite').onclick = copyInvite;
$('leave').onclick = () => {
  if (view?.phase === 'play' && view.order.includes(view.you) && !confirm('Leave this round?')) return;
  conn.leave();
  history.replaceState(null, '', '/');
  $('code').value = '';
  showHome();
};
const muteLabel = () => ($('mute').textContent = isMuted() ? 'Sound off' : 'Sound on');
$('mute').onclick = () => (toggleMute(), muteLabel());
muteLabel();

setInterval(() => {
  if (!deadline) return void ($('round').textContent = '');
  const left = Math.max(0, deadline - performance.now()) / 1000;
  const secs = Math.ceil(left);
  for (const c of document.querySelectorAll('.clock')) {
    c.textContent = secs;
    c.classList.toggle('low', secs <= 5);
  }
  if (view?.turn === view?.you && secs <= 5 && secs > 0 && secs !== lastTick) sound('tick');
  lastTick = secs;
  const round = Math.ceil(Math.max(0, roundEnd - performance.now()) / 1000);
  $('round').textContent = roundEnd ? `${Math.floor(round / 60)}:${String(round % 60).padStart(2, '0')}` : '';
  $('round').classList.toggle('low', !!roundEnd && round <= 30);
  $('timer').querySelector('i').style.transform = `scaleX(${Math.min(1, (left * 1000) / view.turnMs)})`;
  $('timer').classList.toggle('low', secs <= 5);
}, 100);

// ---------- Start ----------

$('name').value = localStorage.getItem('pile-on:name') ?? '';
setupAccount((me) => ($('name').value = me.name), toast);
refreshAccount().then((me) => {
  if (me && !$('name').value) $('name').value = me.name;
});
$('code').value = invited?.slice(0, 5).toUpperCase() ?? '';
updateGo();

// Card faces are painted once, so the lettering has to be loaded first.
await Promise.all(['900 80px Figtree', 'italic 900 80px Figtree'].map((f) => document.fonts.load(f))).catch(() => {});
setupMenu((color) => table?.setFelt(color), (e) => conn?.send({ t: 'react', e }));
try {
  table = new Table($('table'));
  table.setFelt(feltColor());
  table.onCard = chooseCard;
  table.onDeck = drawCard;
  table.onLayout = () => view && placeLabels();
  // A refresh mid-game goes straight back to the same seat.
  if (invited && $('name').value && sessionStorage.getItem(`pile-on:${$('code').value}`)) connect($('code').value, $('name').value);
} catch (err) {
  console.error(err);
  $('home-error').textContent = 'This game needs 3D graphics (WebGL), which this browser has turned off.';
  setBusy(true);
}
