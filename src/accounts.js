import { DurableObject } from 'cloudflare:workers';

const SESSION_MS = 90 * 24 * 60 * 60_000;
const WINDOW_MS = 15 * 60_000;
const PER_IP = 20; // sign-in and sign-up attempts per address, per window
const PER_NAME = 30; // sign-in attempts per account, per window
const ITERATIONS = 100_000; // the most Workers allows for PBKDF2
const MODES = ['easy', 'medium', 'hard', 'friends'];

const encoder = new TextEncoder();
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(s)));

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: ITERATIONS }, key, 256));
}

// A single object holding every account, its sign-ins and its results.
// Passwords and sign-in tokens are only ever stored hashed.
export class Accounts extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, salt TEXT NOT NULL, hash TEXT NOT NULL,
        created INTEGER NOT NULL, streak INTEGER NOT NULL DEFAULT 0, best INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS results (
        user TEXT NOT NULL, mode TEXT NOT NULL, played INTEGER NOT NULL, won INTEGER NOT NULL, PRIMARY KEY (user, mode)
      );
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS attempts (who TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL);
    `);
  }

  one(query, ...args) {
    return this.sql.exec(query, ...args).toArray()[0];
  }

  // Counted before the password is checked, so parallel guesses count too.
  allowed(who, limit) {
    const now = Date.now();
    this.sql.exec('DELETE FROM attempts WHERE until < ?', now);
    const { n } = this.one(
      'INSERT INTO attempts VALUES (?, 1, ?) ON CONFLICT (who) DO UPDATE SET n = n + 1 RETURNING n', who, now + WINDOW_MS,
    );
    return n <= limit;
  }

  async signUp(name, password, ip) {
    if (typeof name !== 'string' || !/^[A-Za-z0-9_]{3,16}$/.test(name)) return { error: 'Usernames are 3 to 16 letters, numbers or underscores.' };
    if (typeof password !== 'string' || password.length < 8 || password.length > 100) return { error: 'Passwords need at least 8 characters.' };
    if (!this.allowed(`ip:${ip}`, PER_IP)) return { error: 'Too many tries. Wait 15 minutes.' };
    const salt = randomHex(16);
    const hash = await hashPassword(password, salt);
    const id = crypto.randomUUID();
    const added = this.one('INSERT INTO users (id, name, salt, hash, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id', id, name, salt, hash, Date.now());
    if (!added) return { error: 'That username is taken.' };
    return this.newSession(id);
  }

  async signIn(name, password, ip) {
    const wrong = { error: 'Wrong username or password.' };
    if (typeof name !== 'string' || typeof password !== 'string' || name.length > 16 || password.length > 100) return wrong;
    if (!this.allowed(`ip:${ip}`, PER_IP) || !this.allowed(`name:${name.toLowerCase()}`, PER_NAME)) return { error: 'Too many tries. Wait 15 minutes.' };
    const user = this.one('SELECT * FROM users WHERE name = ?', name);
    if (!user) return wrong;
    const hash = await hashPassword(password, user.salt);
    if (!crypto.subtle.timingSafeEqual(encoder.encode(hash), encoder.encode(user.hash))) return wrong;
    return this.newSession(user.id);
  }

  async newSession(id) {
    const token = randomHex(32);
    const hashed = await sha256(token);
    this.sql.exec('DELETE FROM sessions WHERE expires < ?', Date.now());
    this.sql.exec('INSERT INTO sessions VALUES (?, ?, ?)', hashed, id, Date.now() + SESSION_MS);
    return { token, maxAge: SESSION_MS / 1000, me: this.profile(id) };
  }

  async signOut(token) {
    this.sql.exec('DELETE FROM sessions WHERE token = ?', await sha256(token));
  }

  async userId(token) {
    return this.one('SELECT user FROM sessions WHERE token = ? AND expires > ?', await sha256(token), Date.now())?.user ?? null;
  }

  async me(token) {
    const id = await this.userId(token);
    return id && this.profile(id);
  }

  profile(id) {
    const user = this.one('SELECT name, streak, best FROM users WHERE id = ?', id);
    if (!user) return null;
    const modes = Object.fromEntries(MODES.map((m) => [m, { played: 0, won: 0 }]));
    for (const r of this.sql.exec('SELECT mode, played, won FROM results WHERE user = ?', id)) modes[r.mode] = { played: r.played, won: r.won };
    return { ...user, modes };
  }

  async record(results) {
    this.ctx.storage.transactionSync(() => {
      for (const { user, mode, won } of results) {
        const w = won ? 1 : 0;
        this.sql.exec(
          'INSERT INTO results VALUES (?, ?, 1, ?) ON CONFLICT (user, mode) DO UPDATE SET played = played + 1, won = won + excluded.won', user, mode, w,
        );
        this.sql.exec('UPDATE users SET streak = CASE WHEN ?1 THEN streak + 1 ELSE 0 END, best = MAX(best, CASE WHEN ?1 THEN streak + 1 ELSE 0 END) WHERE id = ?2', w, user);
      }
    });
  }
}
