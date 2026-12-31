// The page: lobby, table controls, and playing out what the server says.
import * as sound from './sound.js';
import { CHIPS, DEALERS, PAIRS, PLUS3, SEATS, TABLES, advice, eventMs, isBlackjack, sideMax, value } from './shared.js';

const $ = (id) => document.getElementById(id);
const money = (n) => Math.round(n).toLocaleString('en-US');
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const REACTIONS = ['👏', '😂', '😮', '😭', '🔥', '🍀', '🍸', '👋'];
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

let me = null;
let table = null; // the table we are at

// ---------- Lobby ----------

const api = async (path, body) => {
  const res = await fetch(`/api/${path}`, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error('The house is not answering. Try again in a moment.');
  return res.json();
};
const lobbyError = (text = '') => ($('lobby-error').textContent = text);

function buildLobby() {
  for (const [id, t] of Object.entries(TABLES)) {
    const b = el('button', `table ${t.felt}`);
    b.dataset.table = id;
    const img = el('img');
    img.src = `img/${t.dealer}.webp`;
    img.alt = `${DEALERS[t.dealer]}, your dealer`;
    const text = el('span', 'text');
    text.append(el('strong', '', t.name), el('span', 'limits', `$${money(t.min)} to $${money(t.max)}`), el('span', 'seats', `${DEALERS[t.dealer]} is dealing`));
    b.append(img, text);
    b.onclick = () => enter(id);
    $('tables').append(b);
    const o = el('option', '', `$${money(t.min)} to $${money(t.max)}`);
    o.value = id;
    $('stakes').append(o);
  }
}

async function refresh() {
  const data = await api('lobby').catch(() => null);
  if (!data) return;
  me = data.me;
  if (me && document.activeElement !== $('name') && !$('name').value) $('name').value = me.name;
  $('purse').hidden = !me;
  $('purse').textContent = me ? `$${money(me.balance)} in chips` : '';
  for (const [id, p] of Object.entries(data.players)) {
    const dealer = DEALERS[TABLES[id].dealer];
    document.querySelector(`[data-table="${id}"] .seats`).textContent = p.seated ? `${dealer} is dealing · ${p.seated} of ${SEATS} seats taken` : `${dealer} is dealing · all seats open`;
  }
  $('top').replaceChildren(...data.top.map((p) => {
    const li = el('li');
    li.append(el('span', '', p.name), el('b', '', `$${money(p.balance)}`));
    return li;
  }));
  if (!data.top.length) $('top').append(el('li', 'none', 'Nobody has played yet. Go first.'));
}

// Make sure the house knows our name before we sit down.
async function introduce() {
  const name = $('name').value.trim();
  if (!name) {
    $('name').focus();
    lobbyError('Tell the dealer your name first.');
    return false;
  }
  lobbyError();
  if (me?.name === name) return true;
  const r = await api('me', { name });
  if (r.error) lobbyError(r.error);
  else me = r.me;
  return !r.error;
}

async function enter(id) {
  try {
    if (!(await introduce())) return;
    history.pushState(null, '', `#${id}`);
    await open(id);
  } catch (err) {
    lobbyError(err.message);
  }
}

$('who').onsubmit = (e) => {
  e.preventDefault();
  introduce().then((ok) => ok && refresh());
};
$('open').onclick = async () => {
  try {
    if (!(await introduce())) return;
    const r = await api('tables', { stakes: $('stakes').value });
    if (r.error) lobbyError(r.error);
    else await enter(r.code);
  } catch (err) {
    lobbyError(err.message);
  }
};
$('private').onsubmit = (e) => {
  e.preventDefault();
  const code = $('code').value.trim().toUpperCase();
  if (/^[A-Z0-9]{5}$/.test(code)) enter(code);
  else lobbyError('A table code has five letters or numbers.');
};

// ---------- At the table ----------

class Game {
  constructor(id) {
    this.id = id;
    this.queue = [];
    this.shown = []; // cards on the felt right now: shown[seat][hand]
    this.dealer = [];
    this.mine = { bet: 0, pp: 0, tp: 0 };
    this.tries = 0;
    this.marks = new Map();
    this.chip = 25;
    this.hints = localStorage.getItem('gotham:hints') === '1';
    this.connect();
  }

  connect() {
    const url = new URL(`/api/table/${this.id}/ws`, location.href);
    url.protocol = url.protocol.replace('http', 'ws');
    const ws = (this.ws = new WebSocket(url));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 'state') {
        this.tries = 0;
        m.until = m.left === null ? null : performance.now() + m.left;
        this.queue.push(m);
        this.pump();
      } else if (m.t === 'error') {
        this.toast(m.message);
        if (this.st) this.syncBets(this.st, true);
      } else if (m.t === 'react') this.emoji(m);
      else if (m.t === 'comp') this.toast(m.s === this.st?.you ? `The house stakes you $${money(m.amount)}. Good luck.` : 'The house stakes a player.');
    };
    ws.onclose = (e) => {
      if (this.done) return;
      if (e.code === 4004 || e.code === 4001) {
        leave(e.code === 4004 ? 'That table has closed. Check the code, or open a new one.' : 'Tell the dealer your name first.');
        return;
      }
      this.call('Reconnecting…');
      this.fresh = true;
      setTimeout(() => !this.done && this.connect(), Math.min(8000, 500 * 2 ** this.tries++));
    };
  }

  send(msg) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  close() {
    this.done = true;
    this.send({ t: 'leave' });
    this.ws.close(1000);
  }

  // ---------- Playing out the server's messages ----------

  async pump() {
    if (this.running) return;
    this.running = true;
    while (this.queue.length && !this.done) {
      const m = this.queue.shift();
      if (!this.scene) await this.load(m);
      const skip = this.fresh || document.hidden || this.queue.length > 3 || !this.st;
      this.next = m;
      if (skip) this.snap(m);
      else {
        if (!m.can) $('moves').hidden = true;
        for (const e of m.events) {
          if (document.hidden || this.done) break;
          await this.play(e, m);
        }
        this.settleInto(m);
      }
      this.fresh = false;
    }
    this.running = false;
  }

  async load(m) {
    const [{ Scene }] = await Promise.all([import('./scene.js'), document.fonts.load('40px "DM Serif Display"'), document.fonts.load('600 20px Figtree')]);
    if (!stage) {
      $('view').replaceWith(Object.assign(document.createElement('canvas'), { id: 'view' }));
      stage = new Scene($('view'));
      stage.key = `${m.info.dealer}${m.info.min}`;
      await stage.build(m.info, (k) => ($('load').style.width = `${k * 100}%`));
    }
    this.scene = stage;
    stage.onFrame = () => this.frame();
    document.body.classList.add('ready');
    $('table-name').textContent = m.info.name;
    $('limits').textContent = `$${money(m.info.min)} to $${money(m.info.max)}`;
    this.chip = CHIPS.filter((c) => c <= m.info.min).at(-1) ?? 5;
    if (m.info.min === 10) this.chip = 25;
    this.buildRack(m.info);
    sound.say(Math.random() < 0.5 ? 'welcome' : 'welcome2');
  }

  // Jump straight to a snapshot.
  snap(m) {
    this.scene.place(m);
    this.shown = m.seats.map((s) => s?.hands.map((h) => ({ cards: [...h.cards], split: h.split, result: h.result })) ?? []);
    this.dealer = [...m.dealer];
    this.settleInto(m, true);
  }

  settleInto(m, snapped) {
    const before = this.st;
    // If the felt does not match what the server says, trust the server.
    const same = m.seats.every((s, i) => (s?.hands.length ?? 0) === (this.shown[i]?.length ?? 0) && (s?.hands ?? []).every((h, k) => h.cards.length === this.shown[i][k].cards.length)) && m.dealer.length === this.dealer.length;
    if (!same && !snapped) return this.snap(m);
    this.st = m;
    if (m.you !== before?.you) this.scene.setSeat(m.you);
    if (m.you < 0 && !this.sat) {
      const free = [2, 1, 3, 0, 4].find((i) => !m.seats[i]);
      if (free !== undefined) this.send({ t: 'sit', seat: free });
      else this.toast('Every seat is taken. Watch a hand while you wait.');
      this.sat = true;
    }
    if (m.phase === 'bet' && before?.phase !== 'bet') {
      this.mine = { bet: 0, pp: 0, tp: 0 };
      if (m.you >= 0) sound.say(Math.random() < 0.6 ? 'bets' : 'bets2');
      this.warned = false;
    }
    this.syncBets(m);
    m.seats.forEach((s, i) => s?.ins && m.phase === 'play' && this.scene.setStack(`ins:${i}`, s.ins));
    this.scene.active = m.phase === 'play' && m.turn ? m.turn.s : m.phase === 'bet' && m.you >= 0 && !this.mine.bet ? m.you : -1;
    if (m.turn) this.scene.dealer.look.copy(this.scene.cardHome(m.turn.s, m.turn.h, 0).p).setY(1.25);
    else this.scene.dealer.look.copy(this.scene.eye);
    if (m.can && !(before?.can && before.turn?.h === m.turn.h && before.round === m.round && before.seats[m.you]?.hands.length === m.seats[m.you].hands.length)) {
      sound.fx('turn');
      const v = value(m.seats[m.you].hands[m.turn.h].cards);
      sound.say(v.soft ? `s${v.total}` : `n${v.total}`);
    }
    this.controls();
  }

  // Chips waiting on the betting spots.
  syncBets(m, reset) {
    if (m.phase !== 'bet') return;
    m.seats.forEach((s, i) => {
      if (i === m.you && s) {
        if (reset || s.ready) this.mine = { bet: s.bet, pp: s.pp, tp: s.tp };
        this.showBets(i, this.mine);
      } else this.showBets(i, s ?? { bet: 0, pp: 0, tp: 0 });
    });
    if (reset) this.controls();
  }

  showBets(i, b) {
    this.scene.setStack(`bet:${i}:0`, b.bet);
    this.scene.setStack(`pp:${i}`, b.pp);
    this.scene.setStack(`tp:${i}`, b.tp);
  }

  hand(s, h) {
    this.shown[s] ??= [];
    return (this.shown[s][h] ??= { cards: [] });
  }

  async play(e, m) {
    const { scene } = this;
    const mine = e.s === m.you && m.you >= 0;
    const pace = wait(eventMs(e));
    const chips = (n) => scene.constructor.split(n).length;
    switch (e.e) {
      case 'shuffle':
        sound.say('shuffle');
        scene.shuffle(() => sound.fx('riffle'));
        break;
      case 'nomore':
        this.locked = true;
        this.controls();
        sound.say(Math.random() < 0.7 ? 'nomore' : 'luck');
        // Bets that arrived at the last moment.
        m.seats.forEach((s, i) => s && this.showBets(i, { bet: s.hands[0]?.bet ?? 0, pp: s.pp, tp: s.tp }));
        break;
      case 'card':
        sound.fx('slide');
        scene.active = e.s;
        scene.dealCard(e.s, e.h ?? 0, e.c, () => {
          sound.fx('land');
          if (e.s < 0) this.dealer.push(e.c);
          else {
            const hand = this.hand(e.s, e.h);
            hand.cards.push(e.c);
            const { total } = value(hand.cards);
            if (hand.cards.length > 2 && total <= 21) sound.say(`n${total}`);
            if (isBlackjack(hand)) {
              sound.say(mine ? 'bj2' : 'bj');
              if (mine) (sound.fx('big'), scene.dealer.react('happy'));
            }
          }
        });
        break;
      case 'side': {
        const [name, odds] = (e.key === 'pp' ? PAIRS : PLUS3)[e.kind];
        if (mine) sound.fx(odds >= 25 ? 'big' : 'win');
        sound.say(odds >= 25 ? 'big' : 'side');
        this.pop(e.key, e.s, 0, `${name} +$${money(e.won)}`, 'win');
        scene.payOut(`${e.key}:${e.s}`, e.won).then((g) => (sound.fx('chip', 5), scene.goHome([g, scene.stacks.get(`${e.key}:${e.s}`)], e.s)));
        break;
      }
      case 'sidelost':
        scene.take(`${e.key}:${e.s}`);
        sound.fx('rake');
        await wait(160);
        break;
      case 'insure': sound.say('insurance'); break;
      case 'peek':
        scene.peek().then(() => !e.bj && sound.say('nobj'));
        break;
      case 'double':
        sound.fx('chip', 4);
        sound.say('double');
        scene.setStack(`bet:${e.s}:${e.h}`, e.bet, 'player');
        break;
      case 'split': {
        sound.fx('chip', 4);
        sound.say('split');
        const hand = this.hand(e.s, e.h);
        hand.split = true;
        this.shown[e.s].splice(e.h + 1, 0, { cards: [hand.cards.pop()], split: true });
        scene.splitHand(e.s, e.h, m.seats[e.s].hands[e.h].bet / (m.seats[e.s].hands[e.h].doubled ? 2 : 1));
        break;
      }
      case 'bust':
        sound.say(Math.random() < 0.6 ? 'bust' : 'bust2');
        if (mine) scene.dealer.react('sorry');
        this.hand(e.s, e.h).result = 'bust';
        scene.take(`bet:${e.s}:${e.h}`).then(() => sound.fx('rake'));
        break;
      case 'surrender': sound.say('surrender'); break;
      case 'flip':
        await scene.flip(e.c, () => {
          sound.fx('flip');
          this.dealer[1] = e.c;
        });
        break;
      case 'dealer':
        if (e.bj) sound.say('dbj');
        else if (e.bust) sound.say(Math.random() < 0.5 ? 'dbust' : 'dbust2');
        else if (e.live) sound.say(`d${e.total}`);
        if (e.bust) scene.dealer.react('happy');
        break;
      case 'insured':
        if (e.won) scene.payOut(`ins:${e.s}`, e.won).then((g) => scene.goHome([g, scene.stacks.get(`ins:${e.s}`)], e.s));
        else scene.take(`ins:${e.s}`);
        break;
      case 'result': this.result(e, mine); break;
      case 'clear':
        this.shown = [];
        this.dealer = [];
        for (const k of [...scene.stacks.keys()]) scene.take(k);
        await scene.sweep(() => sound.fx('sweep'));
        scene.setUsed(m.used);
        this.locked = false;
        break;
      case 'tip':
        sound.fx('chip', 2);
        sound.say('thanks');
        scene.dealer.react('happy');
        this.pop('rail', e.s, 0, 'Tipped the dealer');
        break;
    }
    await pace;
  }

  result(e, mine) {
    const { scene } = this;
    const key = `bet:${e.s}:${e.h}`;
    const profit = e.back - e.bet;
    this.hand(e.s, e.h).result = e.r;
    if (e.r === 'bust') return;
    if (e.r === 'lose' || e.r === 'surrender') {
      scene.take(key);
      sound.fx('rake');
      if (mine) {
        this.pop('hand', e.s, e.h, e.r === 'lose' ? `-$${money(e.bet)}` : `-$${money(-profit)}`, 'lose');
        sound.say(Math.random() < 0.5 ? 'lose' : 'lose2');
      }
      return;
    }
    if (e.r === 'push') {
      this.pop('hand', e.s, e.h, 'Push');
      if (mine) sound.say('push');
      scene.goHome([scene.stacks.get(key)], e.s);
      return;
    }
    this.pop('hand', e.s, e.h, `+$${money(profit)}`, 'win');
    if (mine) {
      sound.fx(e.r === 'blackjack' ? 'big' : 'win');
      if (e.r === 'win') sound.say(Math.random() < 0.5 ? 'win' : 'win2');
      scene.dealer.react('happy');
    }
    scene.payOut(key, profit).then((g) => {
      sound.fx('chip', 6);
      return scene.goHome([g, scene.stacks.get(key)], e.s);
    });
  }

  // ---------- Controls ----------

  buildRack(info) {
    const list = CHIPS.filter((c) => c <= info.max && c * 40 >= info.min);
    $('rack').replaceChildren(...list.map((c) => {
      const b = el('button', `chip c${c}`, c >= 1000 ? `${c / 1000}K` : c);
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', `${money(c)} chip`);
      b.dataset.chip = c;
      b.onclick = () => {
        this.chip = c;
        sound.fx('chip');
        this.controls();
      };
      return b;
    }));
  }

  get canBet() {
    return this.st?.phase === 'bet' && this.st.you >= 0 && !this.locked && !this.st.seats[this.st.you].ready;
  }

  add(kind, amount = this.chip) {
    if (!this.canBet) return;
    const { info, you, seats } = this.st;
    const max = kind === 'bet' ? info.max : sideMax(info);
    const free = seats[you].balance - this.mine.bet - this.mine.pp - this.mine.tp;
    const n = Math.min(amount, max - this.mine[kind], free - (free % 5));
    if (n <= 0) return this.toast(free < 5 ? 'That is all your chips.' : `The limit here is $${money(max)}.`);
    if (kind !== 'bet' && !this.mine.bet) return this.toast('Place your main bet first.');
    this.mine[kind] += n;
    this.push();
    sound.fx('chip', 2);
  }

  push(ready = false) {
    this.showBets(this.st.you, this.mine);
    if (this.mine.bet === 0 || this.mine.bet >= this.st.info.min) this.send({ t: 'bet', ...this.mine, ready });
    this.scene.active = this.mine.bet ? -1 : this.st.you;
    this.controls();
  }

  deal() {
    if (!this.canBet) return;
    if (this.mine.bet < this.st.info.min) return this.toast(`The minimum bet is $${money(this.st.info.min)}.`);
    localStorage.setItem(`gotham:last:${this.st.info.min}`, JSON.stringify(this.mine));
    this.push(true);
  }

  rebet() {
    if (!this.canBet) return;
    let last;
    try {
      last = JSON.parse(localStorage.getItem(`gotham:last:${this.st.info.min}`));
    } catch {
      last = null;
    }
    if (!last?.bet) return this.toast('Nothing to repeat yet.');
    if (last.bet + last.pp + last.tp > this.st.seats[this.st.you].balance) return this.toast('Not enough chips to repeat that.');
    this.mine = { bet: last.bet, pp: last.pp, tp: last.tp };
    sound.fx('chip', 4);
    this.push();
  }

  move(move) {
    if (!this.st?.can?.[move] || this.running) return;
    this.st.can = null;
    this.controls();
    this.send({ t: 'act', move });
  }

  controls() {
    const { st } = this;
    const seat = st.seats[st.you];
    const bet = this.canBet;
    $('betting').hidden = !bet;
    if (bet) {
      for (const b of $('rack').children) {
        b.setAttribute('aria-checked', Number(b.dataset.chip) === this.chip);
        b.disabled = Number(b.dataset.chip) > seat.balance;
      }
      $('deal').disabled = this.mine.bet < st.info.min;
      $('clear').disabled = !this.mine.bet;
      $('again').textContent = this.mine.bet ? 'Double it' : 'Rebet';
    }
    $('insure').hidden = !(st.phase === 'insure' && seat?.hands.length && seat.ins === null);
    if (seat) $('ins-cost').textContent = `$${money(Math.floor(seat.bet / 2))}`;
    const { can } = st;
    $('moves').hidden = !can;
    if (can) {
      const hand = seat.hands[st.turn.h];
      const best = this.hints && advice(hand.cards, st.dealer[0], can);
      $('moves').replaceChildren(...[['stand', 'Stand'], ['hit', 'Hit'], ['double', 'Double'], ['split', 'Split'], ['surrender', 'Surrender']].filter(([k]) => can[k]).map(([k, label]) => {
        const b = el('button', `${k}${best === k ? ' best' : ''}`, label);
        b.onclick = () => this.move(k);
        return b;
      }));
    }
    const stake = !seat ? 0 : st.phase === 'bet' ? this.mine.bet + this.mine.pp + this.mine.tp : seat.hands.reduce((n, h) => n + (h.result ? 0 : h.bet), 0);
    $('stake').textContent = `$${money(stake)}`;
    this.balance = (seat?.balance ?? me?.balance ?? 0) - (st.phase === 'bet' ? stake : 0);
    $('book').setAttribute('aria-pressed', this.hints);
    $('tip').disabled = !seat;
    let line = '';
    if (st.you < 0) line = 'Take an open seat to play.';
    else if (bet && !this.mine.bet) line = 'Tap your circle to place a chip.';
    else if (this.locked) line = '';
    else if (st.phase === 'bet' && seat.ready) line = 'Bet placed. Waiting for the table.';
    else if (can) line = seat.hands.length > 1 ? `Your turn, hand ${st.turn.h + 1} of ${seat.hands.length}.` : '';
    else if (st.phase === 'play' && st.turn && st.turn.s !== st.you) line = `${st.seats[st.turn.s].name} is playing.`;
    this.call(line);
  }

  call(text) {
    $('call').textContent = text;
  }

  toast(text) {
    for (const old of document.querySelectorAll('.toast')) if (old.textContent === text) old.remove();
    const t = el('p', 'toast', text);
    t.setAttribute('role', 'alert');
    $('game').append(t);
    setTimeout(() => t.remove(), 3200);
  }

  // A result that floats up from the felt.
  pop(kind, s, h, text, cls = '') {
    const p = kind === 'hand' ? this.scene.anchor('hand', s, h) : this.scene.anchor(kind, s);
    const e = el('b', `pop ${cls}`, text);
    e.style.translate = `${Math.max(70, Math.min(innerWidth - 70, p.x))}px ${p.y}px`;
    $('marks').append(e);
    setTimeout(() => e.remove(), 2400);
  }

  emoji({ s, name, e }) {
    const p = s >= 0 && this.scene ? this.scene.anchor('rail', s) : { x: innerWidth / 2, y: innerHeight * 0.7 };
    const b = el('b', 'react', REACTIONS[e]);
    b.title = name;
    b.style.translate = `${Math.max(30, Math.min(innerWidth - 30, p.x))}px ${p.y}px`;
    $('marks').append(b);
    setTimeout(() => b.remove(), 2600);
  }

  // ---------- Labels that follow the 3D table ----------

  mark(key, make) {
    let m = this.marks.get(key);
    if (!m) {
      m = make();
      $('marks').append(m);
      this.marks.set(key, m);
    }
    m.seen = true;
    return m;
  }

  frame() {
    const { scene, st } = this;
    scene.dealer.say(sound.level());
    if (!st) return;
    for (const m of this.marks.values()) m.seen = false;
    const at = (m, p) => (m.style.translate = `${p.x.toFixed(1)}px ${p.y.toFixed(1)}px`);
    const set = (m, text, cls) => {
      if (m.textContent !== text) m.textContent = text;
      if (m.className !== cls) m.className = cls;
    };
    for (let i = 0; i < SEATS; i++) {
      const s = (this.next ?? st).seats[i] ?? st.seats[i];
      if (!st.seats[i] && st.you < 0) {
        const m = this.mark(`sit${i}`, () => {
          const b = el('button', 'sit', 'Sit here');
          b.onclick = () => this.send({ t: 'sit', seat: i });
          return b;
        });
        at(m, scene.anchor('bet', i));
      }
      if (!s) continue;
      const you = i === st.you;
      if (!you) {
        const m = this.mark(`name${i}`, () => el('div', 'name'));
        set(m, s.name + (s.bot ? ' · house' : s.off ? ' · away' : ''), `name${st.turn?.s === i ? ' on' : ''}`);
        const p = scene.anchor('rail', i);
        at(m, { x: Math.max(48, Math.min(innerWidth - 48, p.x)), y: p.y });
      }
      (this.shown[i] ?? []).forEach((hand, h) => {
        if (!hand.cards.length) return;
        const v = value(hand.cards);
        const m = this.mark(`tot${i}:${h}`, () => el('div', 'total'));
        const on = st.turn?.s === i && st.turn.h === h && st.phase === 'play';
        set(m, isBlackjack(hand) ? 'Blackjack' : v.total > 21 ? `${v.total} bust` : v.soft && v.total < 21 ? `${v.total - 10}/${v.total}` : `${v.total}`, `total${you ? ' you' : ''}${on ? ' on' : ''}${v.total > 21 ? ' bust' : ''}${isBlackjack(hand) ? ' bj' : ''}`);
        at(m, scene.anchor('hand', i, h));
      });
    }
    const up = this.dealer.filter(Boolean);
    if (up.length) {
      const v = value(up);
      const m = this.mark('dealer', () => el('div', 'total'));
      set(m, this.dealer.length === 2 && v.total === 21 && up.length === 2 ? 'Blackjack' : v.total > 21 ? `${v.total} bust` : `${v.total}`, `total${v.total > 21 ? ' bust' : ''}`);
      at(m, scene.anchor('dealer', 0));
    }
    if (this.canBet) {
      for (const [kind, label] of [['bet', 'Main bet'], ['pp', 'Perfect Pairs'], ['tp', '21+3']]) {
        const m = this.mark(`spot-${kind}`, () => {
          const b = el('button', `spot ${kind}`);
          b.setAttribute('aria-label', `Bet on ${label}`);
          b.title = label;
          b.onclick = () => this.add(kind);
          return b;
        });
        const n = this.mine[kind];
        const text = n ? `$${money(n)}` : '';
        if (m.textContent !== text) m.textContent = text;
        at(m, scene.anchor(kind, st.you));
      }
    }
    for (const [k, m] of this.marks) {
      if (m.seen) continue;
      m.remove();
      this.marks.delete(k);
    }
    // Chips count up or down rather than jumping.
    this.purse ??= this.balance;
    this.purse += (this.balance - this.purse) * 0.14;
    if (Math.abs(this.balance - this.purse) < 1) this.purse = this.balance;
    const text = `$${money(this.purse)}`;
    if ($('balance').textContent !== text) $('balance').textContent = text;
    // The clock, for whoever the table is waiting on.
    const left = st.until && !this.running ? st.until - performance.now() : 0;
    const timed = left > 0 && left <= st.clock && ((st.phase === 'bet' && !st.seats[st.you]?.ready) || st.phase === 'insure' || (st.phase === 'play' && !st.seats[st.turn?.s]?.bot));
    $('timer').classList.toggle('on', timed);
    if (timed) {
      $('timer').firstElementChild.style.scale = `${left / st.clock} 1`;
      $('timer').classList.toggle('late', left < 5000);
      if (left < 5000 && st.phase === 'bet' && !this.warned && st.you >= 0) {
        this.warned = true;
        sound.say('last');
      }
      const s = Math.ceil(left / 1000);
      if (s <= 4 && s !== this.ticked && (st.can || this.canBet)) sound.fx('tick');
      this.ticked = s;
    }
  }
}

let stage = null; // the 3D scene is kept while the page is open

async function open(id) {
  if (table) table.close();
  const known = TABLES[id];
  document.body.classList.remove('ready');
  $('load').style.width = '0';
  $('marks').replaceChildren();
  $('lobby').hidden = true;
  $('game').hidden = false;
  if (stage) {
    stage.renderer.setAnimationLoop(null);
    stage.renderer.dispose();
    stage.renderer.forceContextLoss();
    stage = null;
  }
  if (known) sound.start(known.dealer).catch(() => {});
  table = new Game(id);
  window.table = table;
  if (!known) {
    // A private table tells us its dealer once we are in.
    const t = table;
    const poll = setInterval(() => {
      if (t.done || t !== table) clearInterval(poll);
      else if (t.queue[0] || t.st || t.next) {
        clearInterval(poll);
        sound.start((t.st ?? t.next ?? t.queue[0]).info.dealer).catch(() => {});
      }
    }, 100);
  }
}

function leave(message) {
  table?.close();
  table = null;
  sound.stopRoom();
  document.body.classList.remove('ready');
  $('game').hidden = true;
  $('lobby').hidden = false;
  if (location.hash) history.replaceState(null, '', location.pathname);
  lobbyError(message);
  setTimeout(refresh, 400);
}

$('leave').onclick = () => {
  if (table?.st?.seats[table.st.you]?.hands.length && table.st.phase !== 'settle') table.toast('Your hand will be stood and settled without you.');
  sound.say('bye');
  setTimeout(leave, 900);
};
$('deal').onclick = () => table.deal();
$('clear').onclick = () => {
  table.mine = { bet: 0, pp: 0, tp: 0 };
  table.push();
};
$('again').onclick = () => (table.mine.bet ? table.add('bet', table.mine.bet) : table.rebet());
$('insure').onclick = (e) => {
  const yes = e.target.dataset.ins;
  if (!yes || table.running) return;
  table.send({ t: 'insure', yes: yes === '1' });
};
$('tip').onclick = () => table.send({ t: 'tip' });
$('book').onclick = () => {
  table.hints = !table.hints;
  localStorage.setItem('gotham:hints', table.hints ? '1' : '0');
  table.controls();
};
$('wave').onclick = () => {
  $('emoji').hidden = !$('emoji').hidden;
  $('wave').setAttribute('aria-expanded', !$('emoji').hidden);
};
$('emoji').append(...REACTIONS.map((r, i) => {
  const b = el('button', '', r);
  b.setAttribute('aria-label', `Send ${r}`);
  b.onclick = () => {
    table.send({ t: 'react', e: i });
    $('wave').click();
  };
  return b;
}));
for (const k of ['sound', 'music']) {
  $(k).setAttribute('aria-pressed', sound.isOn(k));
  $(k).onclick = () => $(k).setAttribute('aria-pressed', sound.toggle(k));
}
$('help').onclick = () => $('rules').showModal();
$('share').onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    table.toast('Link copied. Send it to a friend.');
  } catch {
    table.toast(location.href);
  }
};
addEventListener('keydown', (e) => {
  if (!table?.st || e.target.matches('input') || e.metaKey || e.ctrlKey || e.altKey || $('rules').open) return;
  const key = { h: 'hit', s: 'stand', d: 'double', p: 'split', r: 'surrender' }[e.key.toLowerCase()];
  if (key) table.move(key);
  else if (e.key === 'Enter' && e.target === document.body) table.deal();
});
document.addEventListener('visibilitychange', () => {
  // Timers and frames stop in a hidden tab: start again from the latest state.
  if (document.hidden || !table?.st) return;
  const last = table.queue.splice(0).at(-1);
  if (last) table.queue.push(last);
  table.fresh = true;
  if (!last && table.next) table.queue.push({ ...table.next, events: [] });
  table.scene?.moves.splice(0).forEach((m) => m.done());
  table.pump();
});
addEventListener('popstate', () => {
  if (!location.hash && table) leave();
});

buildLobby();
refresh().then(() => {
  const id = location.hash.slice(1);
  if (!/^(main|jade|salon|[A-Z0-9]{5})$/.test(id)) return;
  if (me) {
    // Sound needs a click, so ask for one.
    addEventListener('pointerdown', () => table?.st && sound.start(table.st.info.dealer), { once: true });
    open(id);
  } else {
    lobbyError('A seat is waiting for you. Enter your name to join.');
    if (!TABLES[id]) $('code').value = id;
    $('who').onsubmit = (e) => (e.preventDefault(), enter(id));
    $('name').focus();
  }
});
setInterval(() => !table && !document.hidden && refresh(), 10_000);
