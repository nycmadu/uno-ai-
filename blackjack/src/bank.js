import { DurableObject } from 'cloudflare:workers';

const START = 5_000;
const COMP = 1_000; // what the house gives someone who has run out
const LOCK_MS = 30 * 60_000;
const NEW_PER_IP = 30; // new players per address, per hour

const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
export const cleanName = (n) => String(n ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 16);

// One object that knows how many play chips everyone has.
export class Bank extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, name TEXT NOT NULL, balance INTEGER NOT NULL, hands INTEGER NOT NULL DEFAULT 0,
        wins INTEGER NOT NULL DEFAULT 0, best INTEGER NOT NULL DEFAULT 0, at TEXT, seen INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS batches (tbl TEXT PRIMARY KEY, seq INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS joins (ip TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL);
    `);
  }

  one(q, ...a) {
    return this.sql.exec(q, ...a).toArray()[0];
  }

  async find(token) {
    return token ? this.one('SELECT id, name, balance, hands, wins, best, at FROM players WHERE token = ?', await sha256(token)) ?? null : null;
  }

  async create(rawName, ip) {
    const now = Date.now();
    const seen = this.one('SELECT n, until FROM joins WHERE ip = ?', ip);
    const n = seen && seen.until > now ? seen.n + 1 : 1;
    if (n > NEW_PER_IP) return { error: 'Too many new players from here. Try again in an hour.' };
    this.sql.exec('DELETE FROM joins WHERE until <= ?', now);
    this.sql.exec('INSERT OR REPLACE INTO joins VALUES (?, ?, ?)', ip, n, n > 1 ? seen.until : now + 3_600_000);
    const name = cleanName(rawName) || 'Guest';
    const token = hex(crypto.getRandomValues(new Uint8Array(32)));
    this.sql.exec('INSERT INTO players (id, token, name, balance, seen) VALUES (?, ?, ?, ?, ?)', crypto.randomUUID().slice(0, 13), await sha256(token), name, START, now);
    return { token, me: await this.find(token) };
  }

  async rename(token, rawName) {
    const me = await this.find(token);
    const name = cleanName(rawName);
    if (me && name) this.sql.exec('UPDATE players SET name = ? WHERE id = ?', name, me.id);
    return this.find(token);
  }

  // A player sits at one table at a time, so chips cannot be bet twice.
  sit(id, table) {
    const p = this.one('SELECT name, balance, at, seen FROM players WHERE id = ?', id);
    if (!p) return { error: 'Please enter your name again.' };
    if (p.at && p.at !== table && p.seen > Date.now() - LOCK_MS) return { error: 'You still have a seat at another table. Leave it first.' };
    let { balance } = p;
    let comp = 0;
    if (balance < 10) {
      comp = COMP;
      balance += COMP;
    }
    this.sql.exec('UPDATE players SET at = ?, seen = ?, balance = ? WHERE id = ?', table, Date.now(), balance, id);
    return { name: p.name, balance, comp };
  }

  leave(id, table) {
    this.sql.exec('UPDATE players SET at = NULL WHERE id = ? AND at = ?', id, table);
  }

  // Broke at the table: the house comps a fresh stack.
  comp(id, table) {
    const p = this.one('SELECT balance FROM players WHERE id = ? AND at = ?', id, table);
    if (!p || p.balance >= 10) return 0;
    this.sql.exec('UPDATE players SET balance = balance + ? WHERE id = ?', COMP, id);
    return COMP;
  }

  // Tables number their batches, so one that is sent twice counts once.
  settle(table, seq, ledger, stats) {
    if ((this.one('SELECT seq FROM batches WHERE tbl = ?', table)?.seq ?? 0) >= seq) return;
    this.sql.exec('INSERT OR REPLACE INTO batches VALUES (?, ?)', table, seq);
    const now = Date.now();
    for (const [id, delta] of Object.entries(ledger)) this.sql.exec('UPDATE players SET balance = MAX(0, balance + ?), seen = ? WHERE id = ?', delta, now, id);
    for (const [id, s] of Object.entries(stats)) {
      this.sql.exec('UPDATE players SET hands = hands + ?, wins = wins + ?, best = MAX(best, ?) WHERE id = ?', s.hands, s.wins, s.best, id);
    }
  }

  top() {
    return this.sql.exec('SELECT name, balance, best FROM players WHERE hands > 0 ORDER BY balance DESC LIMIT 8').toArray();
  }
}
