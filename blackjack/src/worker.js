import { DurableObject } from 'cloudflare:workers';
import { SEATS, TABLES, advice, eventMs } from '../public/js/shared.js';
import { cleanName } from './bank.js';
import * as game from './game.js';

export { Bank } from './bank.js';

const BET_MS = 16_000;
const TURN_MS = 20_000;
const INSURE_MS = 9_000;
const BOT_MS = 1_100;
const AWAY_MS = 8_000; // turn length for someone who is disconnected: time to reconnect
const AFTER_MS = 1_800; // a look at the result before the next round
const GONE_MS = 45_000; // how long a disconnected player keeps the seat
const MAX_IDLE = 8; // rounds in a row without a bet
const EMPTY_MS = 24 * 60 * 60_000; // private tables are forgotten after a day
const BOTS = 2;
const BOT_NAMES = ['Rosa', 'Eddie', 'Vince', 'Pearl', 'Lou', 'Sal', 'Ingrid', 'Walt', 'Dolores', 'Hank'];
const REACTIONS = 8;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const bank = (env) => env.BANK.getByName('house');
const tokenOf = (request) => request.headers.get('Cookie')?.match(/(?:^|;\s*)gotham-player=([0-9a-f]{64})(?:;|$)/)?.[1];
const newCode = () => Array.from({ length: 5 }, () => CODE_CHARS[game.randomInt(CODE_CHARS.length)]).join('');
const reply = (body, cookie) => Response.json(body, { headers: { 'Cache-Control': 'no-store', ...(cookie && { 'Set-Cookie': cookie }) } });

async function api(request, env, path) {
  const token = tokenOf(request);
  if (request.method === 'GET' && path === 'lobby') {
    const [me, top, ...rooms] = await Promise.all([
      bank(env).find(token), bank(env).top(), ...Object.keys(TABLES).map((id) => env.TABLES.getByName(id).count()),
    ]);
    if (me) delete me.id;
    return reply({ me, top, players: Object.fromEntries(Object.keys(TABLES).map((id, i) => [id, rooms[i]])) });
  }
  // Another site cannot send JSON here without the browser asking first.
  if (request.method !== 'POST' || !request.headers.get('Content-Type')?.startsWith('application/json')) return new Response('Not allowed', { status: 405 });
  const body = (await request.json().catch(() => null)) ?? {};
  if (path === 'me') {
    if (!cleanName(body.name)) return reply({ error: 'Please enter a name.' });
    const known = await bank(env).rename(token, body.name);
    if (known) return reply({ me: { name: known.name, balance: known.balance } });
    const made = await bank(env).create(body.name, request.headers.get('CF-Connecting-IP') ?? 'local');
    if (made.error) return reply(made);
    return reply({ me: { name: made.me.name, balance: made.me.balance } }, `gotham-player=${made.token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=34560000`);
  }
  if (path === 'tables') {
    if (!(await bank(env).find(token))) return reply({ error: 'Please enter a name first.' });
    if (!Object.hasOwn(TABLES, body.stakes)) return reply({ error: 'Choose a table first.' });
    for (let i = 0; i < 5; i++) {
      const code = newCode();
      if (await env.TABLES.getByName(code).create(code, body.stakes)) return reply({ code });
    }
  }
  return new Response('Not found', { status: 404 });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const socket = url.pathname.match(/^\/api\/table\/(main|jade|salon|[A-Z0-9]{5})\/ws$/);
    if (!socket) return url.pathname.startsWith('/api/') ? api(request, env, url.pathname.slice(5)) : new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const origin = request.headers.get('Origin');
    if (origin && new URL(origin).host !== url.host) return new Response('Not allowed', { status: 403 });
    const me = await bank(env).find(tokenOf(request));
    // Always overwritten, so a player cannot claim to be someone else.
    const headers = new Headers(request.headers);
    headers.set('X-Player', me?.id ?? '');
    headers.set('X-Name', encodeURIComponent(me?.name ?? ''));
    headers.set('X-Table', socket[1]);
    headers.delete('Cookie');
    return env.TABLES.getByName(socket[1]).fetch(new Request(request, { headers }));
  },
};

// One Durable Object per table. It holds the shoe and the chips on the felt,
// and sleeps between messages so an idle table costs nothing.
export class Table extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.st = (await ctx.storage.get('state')) ?? null;
    });
  }

  open(id, info, isPrivate) {
    this.st = Object.assign(game.newTable(id, info), { private: isPrivate, seq: 0, pending: [], released: [] });
  }

  async create(code, stakes) {
    if (this.st) return false;
    this.open(code, { ...TABLES[stakes], name: `Private table ${code}` }, true);
    await this.commit();
    return true;
  }

  count() {
    return { seated: this.st?.seats.filter((s) => s && !s.bot).length ?? 0, here: this.online().size };
  }

  sockets() {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN && ws.deserializeAttachment()?.id);
  }

  online(except) {
    return new Set(this.sockets().filter((ws) => ws !== except).map((ws) => ws.deserializeAttachment().id));
  }

  async fetch(request) {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const table = request.headers.get('X-Table');
    if (!this.st && Object.hasOwn(TABLES, table)) this.open(table, { ...TABLES[table] }, false);
    const id = request.headers.get('X-Player');
    if (!this.st || !id) {
      server.close(this.st ? 4001 : 4004, this.st ? 'no player' : 'no such table');
      return new Response(null, { status: 101, webSocket: client });
    }
    server.serializeAttachment({ id, name: decodeURIComponent(request.headers.get('X-Name')) });
    await this.commit();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (!this.st || typeof raw !== 'string' || raw.length > 500) return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const { id, name } = ws.deserializeAttachment() ?? {};
    if (!id || !msg || typeof msg !== 'object') return;
    const st = this.st;
    let error;
    switch (msg.t) {
      case 'ping': return ws.send('{"t":"pong"}');
      case 'sit': error = await this.sit(id, msg.seat); break;
      case 'leave': this.release(id); break;
      case 'bet': error = game.bet(st, id, msg); break;
      case 'insure': error = this.busy() ? 'One moment.' : game.insure(st, id, msg.yes === true); break;
      case 'act': error = this.busy() ? 'One moment.' : game.act(st, id, String(msg.move)); break;
      case 'tip': error = this.tip(id); break;
      case 'react': return this.react(id, name, msg.e);
      default: return;
    }
    if (error) ws.send(JSON.stringify({ t: 'error', message: error }));
    else await this.commit();
  }

  // The dealer is still handling cards; a little slack for network delay.
  busy() {
    return Date.now() < (this.st.busyUntil ?? 0) - 1200;
  }

  async sit(id, seat) {
    const { st } = this;
    if (game.seatOf(st, id) >= 0) return 'You already have a seat.';
    if (!Number.isInteger(seat) || seat < 0 || seat >= SEATS || st.seats[seat]) return 'That seat is taken.';
    if (st.released.includes(id)) await this.flush();
    const p = await bank(this.env).sit(id, st.id);
    if (p.error) return p.error;
    const error = game.sit(st, seat, { id, name: p.name, balance: p.balance });
    // Only give the place back if the seat they do hold is not at this table.
    if (error && game.seatOf(st, id) < 0) await bank(this.env).leave(id, st.id);
    return error;
  }

  release(id) {
    const { st } = this;
    game.stand_up(st, id);
    if (game.seatOf(st, id) < 0 && !st.released.includes(id)) st.released.push(id);
  }

  tip(id) {
    const s = this.st.seats[game.seatOf(this.st, id)];
    if (!s) return 'Take a seat first.';
    if (s.balance < 5 + s.bet + s.pp + s.tp || Date.now() < (s.tipped ?? 0) + 1500) return 'Not just now.';
    s.tipped = Date.now();
    s.balance -= 5;
    this.st.ledger[id] = (this.st.ledger[id] ?? 0) - 5;
    this.st.events.push({ e: 'tip', s: this.st.seats.indexOf(s) });
  }

  // Emoji are passed straight on and never saved.
  react(id, name, e) {
    const now = Date.now();
    this.reacted ??= new Map();
    if (!Number.isInteger(e) || e < 0 || e >= REACTIONS || now < (this.reacted.get(id) ?? 0) + 800) return;
    this.reacted.set(id, now);
    this.send({ t: 'react', s: game.seatOf(this.st, id), name, e });
  }

  send(msg) {
    const text = JSON.stringify(msg);
    for (const ws of this.sockets()) this.sendTo(ws, text);
  }

  sendTo(ws, text) {
    try {
      ws.send(text);
    } catch {
      // Socket closed underneath us; its close handler will tidy up.
    }
  }

  async webSocketClose(ws) {
    try {
      ws.close(1000); // Answer the close, or the browser waits a long time to reconnect.
    } catch {
      // Already closed.
    }
    if (this.st && ws.deserializeAttachment()?.id) await this.commit(ws);
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }

  // ---------- Running the table ----------

  humans(online) {
    return this.st.seats.filter((s) => s && !s.bot && !s.leaving && online.has(s.id));
  }

  // House players keep a public table lively, and always leave a free seat.
  regulars(people) {
    const { st } = this;
    const bots = st.seats.filter((s) => s?.bot);
    const taken = st.seats.filter((s) => s && !s.bot).length;
    const want = st.private || !people ? 0 : Math.min(BOTS, SEATS - 1 - taken);
    if (bots.length > want || (bots.length && Math.random() < 0.04)) st.seats[st.seats.indexOf(bots[game.randomInt(bots.length)])] = null;
    else if (bots.length < want) {
      const free = st.seats.flatMap((s, i) => (s ? [] : [i]));
      const names = BOT_NAMES.filter((n) => !st.seats.some((s) => s?.name === n));
      game.sit(st, free[game.randomInt(free.length)], { id: `bot-${crypto.randomUUID()}`, name: names[game.randomInt(names.length)], bot: true, balance: 1e9 });
      return this.regulars(people);
    }
    for (const s of st.seats) {
      if (!s?.bot || st.phase !== 'bet') continue;
      const steps = [1, 1, 2, 2, 3, 5];
      game.bet(st, s.id, { bet: Math.min(st.info.max, st.info.min * steps[game.randomInt(steps.length)]), pp: game.randomInt(5) ? 0 : 5, tp: game.randomInt(6) ? 0 : 5, ready: true });
    }
  }

  async newRound(online) {
    const { st } = this;
    for (const s of st.seats) {
      if (s && !s.bot && (s.leaving || s.idle >= MAX_IDLE || (s.offAt && Date.now() > s.offAt + GONE_MS))) {
        s.hands = [];
        this.release(s.id);
      }
    }
    if (st.dealer.length) st.events.push({ e: 'clear' });
    game.openBets(st);
    const people = this.humans(online).length;
    this.regulars(people);
    if (!people) st.phase = 'idle';
    const broke = this.humans(online).filter((s) => s.balance < 10);
    if (!broke.length) return;
    await this.flush();
    for (const s of broke) {
      const gift = await bank(this.env).comp(s.id, st.id);
      s.balance += gift;
      if (gift) this.send({ t: 'comp', s: st.seats.indexOf(s), amount: gift });
    }
  }

  async alarm() {
    const { st } = this;
    if (!st) return;
    const now = Date.now();
    const online = this.online();
    if (st.private && !online.size && now >= (st.emptySince ?? now) + EMPTY_MS) {
      await this.flush();
      if (!st.pending.length) {
        this.st = null;
        return this.ctx.storage.deleteAll();
      }
    }
    if (st.deadline && now >= st.deadline) {
      st.key = null;
      if (st.phase === 'bet') {
        if (st.seats.some((s) => s && !s.bot && s.bet)) game.deal(st);
        else {
          for (const s of st.seats) if (s && !s.bot) s.idle++;
          await this.newRound(online);
        }
      } else if (st.phase === 'insure') game.closeInsurance(st);
      else if (st.phase === 'settle') await this.newRound(online);
      else if (st.phase === 'play' && st.turn) {
        const s = st.seats[st.turn.s];
        const can = game.options(st);
        game.act(st, s.id, s.bot ? advice(s.hands[st.turn.h].cards, st.dealer[0], can) : 'stand');
      }
    }
    await this.commit();
  }

  // Tell the bank about finished rounds and people who left. Kept until it
  // succeeds, so a hiccup never loses anyone's chips.
  flush() {
    this.flushing = (this.flushing ?? Promise.resolve()).then(async () => {
      const { st } = this;
      if (!st) return;
      if (Object.keys(st.ledger).length || Object.keys(st.stats).length) {
        st.pending.push({ seq: ++st.seq, ledger: st.ledger, stats: st.stats });
        st.ledger = {};
        st.stats = {};
        await this.ctx.storage.put('state', st);
      }
      while (st.pending.length) {
        const b = st.pending[0];
        await bank(this.env).settle(st.id, b.seq, b.ledger, b.stats);
        st.pending.shift();
      }
      while (st.released.length) {
        // They may have sat straight back down.
        if (game.seatOf(st, st.released[0]) < 0) await bank(this.env).leave(st.released[0], st.id);
        st.released.shift();
      }
      await this.ctx.storage.put('state', st);
    }).catch((err) => console.error('Could not reach the bank', err));
    return this.flushing;
  }

  // Set the clock, save, and send everyone their own view of the table.
  async commit(except) {
    const { st } = this;
    const now = Date.now();
    const online = this.online(except);
    for (const s of st.seats) {
      if (!s || s.bot) continue;
      s.off = !online.has(s.id);
      s.offAt = s.off ? (s.offAt ?? now) : null;
    }
    if (online.size) st.emptySince = null;
    else st.emptySince ??= now;
    const people = this.humans(online);
    if (st.phase === 'idle' && people.length) {
      game.openBets(st);
      this.regulars(people.length);
    }

    st.busyUntil = Math.max(now, st.busyUntil ?? 0) + st.events.reduce((ms, e) => ms + eventMs(e), 0);
    const seat = st.turn && st.seats[st.turn.s];
    const key = [st.round, st.phase, st.turn?.s, st.turn?.h, seat?.hands[st.turn.h].cards.length, seat?.hands.length, !!seat?.off].join();
    if (key !== st.key) {
      st.key = key;
      st.clock = { bet: BET_MS, insure: INSURE_MS, settle: AFTER_MS, play: seat?.bot ? BOT_MS : seat?.off ? AWAY_MS : TURN_MS }[st.phase] ?? null;
      st.deadline = st.clock && st.busyUntil + st.clock;
    }
    // Nobody left to wait for: get on with it.
    if (st.phase === 'bet' && people.length && people.every((s) => s.ready)) st.deadline = Math.min(st.deadline, Math.max(st.busyUntil, now) + 500);

    const events = st.events;
    st.events = [];
    const left = st.deadline && st.phase !== 'idle' ? st.deadline - now : null;
    for (const ws of this.sockets()) {
      if (ws === except) continue;
      this.sendTo(ws, JSON.stringify({ t: 'state', ...game.viewFor(st, ws.deserializeAttachment().id), events, left, clock: st.clock }));
    }
    await this.ctx.storage.put('state', st);
    // An empty public table stops after giving its seats up.
    const wake = st.phase !== 'idle' ? st.deadline : st.private && !online.size ? st.emptySince + EMPTY_MS : null;
    if (wake) await this.ctx.storage.setAlarm(wake);
    else await this.ctx.storage.deleteAlarm();
    if ((st.phase === 'settle' && Object.keys(st.ledger).length) || st.pending.length || st.released.length) this.ctx.waitUntil(this.flush());
  }
}
