import { DurableObject } from 'cloudflare:workers';
import * as game from './game.js';
import { LEVELS, botDue, botName, botStep } from './bot.js';
import { closeScore, leaveScore, openScore } from './score.js';

export { Accounts } from './accounts.js';

const CATCH_GRACE_MS = 2_000; // head start for calling your own last card
const AWAY_TURN_MS = 8_000; // turn length for someone who is disconnected
const BOT_MS = 1_000; // thinking time, so people can follow what bots do
const BOT_EXPOSED_MS = 3_500; // longer when there is someone to catch
const EMPTY_ROOM_MS = 60 * 60_000;
const REACTIONS = 8; // how many emoji the page offers
const REACT_GAP_MS = 800;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
}

const COOKIE = 'pile-on-session';
const accounts = (env) => env.ACCOUNTS.getByName('all');
const sessionToken = (request) => request.headers.get('Cookie')?.match(/(?:^|;\s*)pile-on-session=([0-9a-f]{64})(?:;|$)/)?.[1];
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

async function accountApi(request, env, action) {
  const token = sessionToken(request);
  const reply = (body, setCookie) =>
    Response.json(body, { headers: { 'Cache-Control': 'no-store', ...(setCookie && { 'Set-Cookie': setCookie }) } });

  if (action === 'me' && request.method === 'GET') return reply({ me: token ? await accounts(env).me(token) : null });
  if (action === 'leaderboard' && request.method === 'GET') return reply({ players: token ? await accounts(env).leaderboard(token) : null });
  if (action === 'rules' && request.method === 'GET') return reply({ rules: await accounts(env).rules() });
  // Another site cannot send JSON here without the browser asking first.
  if (request.method !== 'POST' || !request.headers.get('Content-Type')?.startsWith('application/json')) {
    return new Response('Not allowed', { status: 405 });
  }
  if (action === 'signout') {
    if (token) await accounts(env).signOut(token);
    return reply({ me: null }, cookie('', 0));
  }
  if (action === 'me' || action === 'leaderboard' || action === 'rules') return new Response('Not allowed', { status: 405 });
  const body = await request.json().catch(() => null);
  if (action === 'admin') {
    const result = await accounts(env).admin(token, body ?? {});
    return result.denied ? new Response('Not found', { status: 404 }) : reply(result);
  }
  if (action === 'password') return reply(token ? await accounts(env).changePassword(token, body?.current, body?.password) : { error: 'Sign in again first.' });
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
  const result = action === 'signup'
    ? await accounts(env).signUp(body?.name, body?.password, ip)
    : await accounts(env).signIn(body?.name, body?.password, ip);
  if (result.error) return reply({ error: result.error });
  return reply({ me: result.me }, cookie(result.token, result.maxAge));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      for (let i = 0; i < 5; i++) {
        const code = newCode();
        if (await env.ROOMS.getByName(code).create(code)) return Response.json({ code });
      }
      return new Response('Could not create a room', { status: 503 });
    }

    const account = url.pathname.match(/^\/api\/(me|signup|signin|signout|password|admin|leaderboard|rules)$/);
    if (account) return accountApi(request, env, account[1]);

    const match = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{5})\/ws$/);
    if (match) {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      // Always overwritten, so a player cannot claim to be someone else.
      const headers = new Headers(request.headers);
      const token = sessionToken(request);
      const user = token ? await accounts(env).userId(token).catch(() => null) : null; // play on without a record
      headers.set('X-User', user ?? '');
      headers.delete('Cookie');
      return env.ROOMS.getByName(match[1]).fetch(new Request(request, { headers }));
    }
    return new Response('Not found', { status: 404 });
  },
};

// One Durable Object per room. It holds the real game state, and sleeps between
// messages (WebSocket hibernation) so an idle table costs nothing.
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.st = (await ctx.storage.get('state')) ?? null;
    });
  }

  async create(code) {
    if (this.st) return false;
    this.st = game.newRoom(code);
    await this.commit();
    return true;
  }

  async fetch(request) {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ user: request.headers.get('X-User') || null });
    if (!this.st) {
      server.send(JSON.stringify({ t: 'gone' }));
      server.close(4004, 'no such room');
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  sockets() {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN && ws.deserializeAttachment()?.id);
  }

  connected(except) {
    return new Set(this.sockets().filter((ws) => ws !== except).map((ws) => ws.deserializeAttachment().id));
  }

  async webSocketMessage(ws, raw) {
    if (!this.st || typeof raw !== 'string' || raw.length > 1000) return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    const id = ws.deserializeAttachment()?.id;
    if (msg.t === 'join') {
      if (!id) await this.join(ws, msg);
      return;
    }
    if (!id) return;

    if (msg.t === 'react') return this.react(id, msg.e);
    const st = this.st;
    let error;
    switch (msg.t) {
      case 'start': {
        // The latest rules from the admin page, or the ones already in use if
        // they cannot be read. Everything after this line runs in one go.
        const rules = await accounts(this.env).rules().catch(() => game.rulesOf(st));
        if (this.st !== st || !st.players.some((p) => p.id === id)) return;
        const online = this.connected();
        if (game.hostId(st, online) !== id) error = 'Only the host can start.';
        else if (st.phase === 'play') error = 'The round has already started.';
        else {
          st.rules = rules;
          error = game.start(st, st.players.filter((p) => p.bot || online.has(p.id)).map((p) => p.id));
        }
        if (!error) {
          st.endsAt = rules.roundMinutes ? Date.now() + rules.roundMinutes * 60_000 : null;
          openScore(st);
        }
        break;
      }
      case 'play': error = game.play(st, id, msg.card, msg.color); break;
      case 'draw': error = game.draw(st, id); break;
      case 'pass': error = game.pass(st, id); break;
      case 'call': error = game.call(st, id); break;
      case 'catch':
        if (st.exposed && Date.now() < st.exposedAt + CATCH_GRACE_MS) error = 'Give them a second to call it!';
        else error = game.catchPlayer(st, id);
        break;
      case 'addBot':
        if (game.hostId(st, this.connected()) !== id) error = 'Only the host can add AI players.';
        else if (st.phase === 'play') error = 'Wait for the round to finish.';
        else if (!Object.hasOwn(LEVELS, msg.level)) error = 'Unknown AI level.';
        else error = game.addPlayer(st, crypto.randomUUID().slice(0, 8), null, botName(st), msg.level);
        break;
      case 'removeBot':
        if (game.hostId(st, this.connected()) !== id) error = 'Only the host can remove AI players.';
        else if (st.phase === 'play') error = 'Wait for the round to finish.';
        else if (st.players.some((p) => p.bot && p.id === msg.id)) game.removePlayer(st, msg.id);
        break;
      case 'leave':
        this.save(leaveScore(st, id));
        game.removePlayer(st, id);
        ws.serializeAttachment(null);
        ws.close(1000, 'left');
        break;
      default: return;
    }
    if (error) ws.send(JSON.stringify({ t: 'error', message: error }));
    else await this.commit();
  }

  // Emoji are passed straight on and never saved.
  react(id, e) {
    const now = Date.now();
    this.reacted ??= new Map();
    if (!Number.isInteger(e) || e < 0 || e >= REACTIONS || now < (this.reacted.get(id) ?? 0) + REACT_GAP_MS) return;
    this.reacted.set(id, now);
    this.shout(id, e);
    // An AI sometimes answers, so solo games are not silent.
    const bots = this.st.players.filter((p) => p.bot);
    if (!bots.length || Math.random() < 0.4) return;
    const bot = bots[game.quickInt(bots.length)];
    this.ctx.waitUntil(scheduler.wait(900 + Math.random() * 900).then(() => this.shout(bot.id, game.quickInt(REACTIONS))));
  }

  shout(by, e) {
    for (const ws of this.sockets()) {
      try {
        ws.send(JSON.stringify({ t: 'react', by, e }));
      } catch {
        // Socket closed underneath us; its close handler will tidy up.
      }
    }
  }

  async join(ws, msg) {
    const st = this.st;
    const online = this.connected();
    const name = String(msg.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Player';
    let p = typeof msg.token === 'string' ? st.players.find((q) => q.token === msg.token) : undefined;
    // A second tab in the same browser is a new player, not a takeover.
    if (p && online.has(p.id) && !msg.sameTab) p = undefined;

    if (p) {
      for (const other of this.sockets()) {
        if (other !== ws && other.deserializeAttachment().id === p.id) other.close(4001, 'opened elsewhere');
      }
      p.name = name;
    } else {
      if (st.players.length >= game.MAX_PLAYERS) {
        // Give the seat of someone who left without saying so, if they are not mid-round.
        const idle = st.players.find((q) => !q.bot && !online.has(q.id) && (st.phase !== 'play' || !st.order.includes(q.id)));
        if (idle) game.removePlayer(st, idle.id);
      }
      const id = crypto.randomUUID().slice(0, 8);
      const error = game.addPlayer(st, id, crypto.randomUUID(), name);
      if (error) {
        ws.send(JSON.stringify({ t: 'full' }));
        return ws.close(4003, 'room full');
      }
      p = st.players[st.players.length - 1];
    }
    p.user = ws.deserializeAttachment()?.user ?? null;
    ws.serializeAttachment({ id: p.id });
    ws.send(JSON.stringify({ t: 'welcome', token: p.token }));
    await this.commit();
  }

  async webSocketClose(ws) {
    await this.dropped(ws);
  }

  async webSocketError(ws) {
    await this.dropped(ws);
  }

  async dropped(ws) {
    if (!this.st || !ws.deserializeAttachment()?.id) return;
    await this.commit(ws);
  }

  async alarm() {
    const st = this.st;
    if (!st) return;
    const now = Date.now();
    if (!this.connected().size) {
      // No emptySince means a restart dropped everyone at once: start counting now.
      if (st.emptySince && now >= st.emptySince + EMPTY_ROOM_MS) {
        this.st = null;
        await this.ctx.storage.deleteAll();
        return;
      }
    } else if (st.phase === 'play' && st.endsAt && now >= st.endsAt) {
      game.endRound(st);
    } else if (st.botAt && now >= st.botAt) {
      st.botKey = null;
      botStep(st);
    } else if (st.deadline && now >= st.deadline) {
      game.timeout(st);
    }
    await this.commit();
  }

  // Add results to people's accounts. A failure must not hold up the game.
  save(results) {
    if (!results.length) return;
    this.ctx.waitUntil(accounts(this.env).record(results).catch((err) => console.error('Could not save results', err)));
  }

  // Update the clock, save, and send everyone their own view of the table.
  async commit(except) {
    const st = this.st;
    const now = Date.now();
    const online = this.connected(except);
    this.save(closeScore(st));
    if (online.size) st.emptySince = null;
    else st.emptySince ??= now;

    const id = game.currentId(st);
    if (!id || !online.size) {
      st.deadline = null; // the game pauses while nobody is here
      st.timedTurn = null;
    } else {
      const here = online.has(id) || !!st.players.find((p) => p.id === id).bot;
      const limit = here ? game.rulesOf(st).turnSeconds * 1000 : AWAY_TURN_MS;
      if (st.timedTurn !== st.turnNo) st.deadline = now + limit;
      else if (!here) st.deadline = Math.min(st.deadline, now + limit);
      st.timedTurn = st.turnNo;
    }

    // When the next bot acts. Unrelated messages must not restart its thinking.
    const botKey = online.size && botDue(st) ? `${st.turnNo}:${st.drawn}:${st.exposed}` : null;
    if (!botKey) st.botAt = null;
    else if (botKey !== st.botKey) st.botAt = now + (st.exposed ? BOT_EXPOSED_MS : BOT_MS);
    st.botKey = botKey;

    if (st.exposed !== st.exposedSeen) st.exposedAt = now;
    st.exposedSeen = st.exposed;
    const clocks = {
      turnMs: game.rulesOf(st).turnSeconds * 1000,
      roundLeft: id && st.endsAt ? Math.max(0, st.endsAt - now) : null,
      catchIn: st.exposed ? Math.max(0, st.exposedAt + CATCH_GRACE_MS - now) : null,
    };
    const remaining = st.deadline ? st.deadline - now : null;
    for (const ws of this.sockets()) {
      if (ws === except) continue;
      const view = game.viewFor(st, ws.deserializeAttachment().id, online, remaining);
      try {
        ws.send(JSON.stringify({ t: 'state', ...view, ...clocks }));
      } catch {
        // Socket closed underneath us; its close handler will tidy up.
      }
    }
    st.events = [];
    await this.ctx.storage.put('state', st);
    const roundEnd = st.deadline ? st.endsAt : null;
    const wake = Math.min(st.botAt ?? Infinity, st.deadline ?? Infinity, roundEnd ?? Infinity);
    await this.ctx.storage.setAlarm(wake < Infinity ? wake : (st.emptySince ?? now) + EMPTY_ROOM_MS);
  }
}
