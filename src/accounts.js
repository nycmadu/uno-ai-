import { DurableObject } from 'cloudflare:workers';
import { cleanRules } from '../public/js/rules.js';

const SESSION_MS = 90 * 24 * 60 * 60_000;
const WINDOW_MS = 15 * 60_000;
const PER_IP = 20; // sign-in and sign-up attempts per address, per window
const PER_NAME = 30; // sign-in attempts per account, per window
const ITERATIONS = 100_000; // the most Workers allows for PBKDF2
const PAGE = 50; // accounts per page in the admin list
const MODES = ['easy', 'medium', 'hard', 'friends'];

const encoder = new TextEncoder();
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(s)));

// Easy to read out loud: no letters or digits that look alike.
function temporaryPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789'; // 31 characters
  let out = '';
  while (out.length < 12) for (const b of crypto.getRandomValues(new Uint8Array(24))) if (b < 248 && out.length < 12) out += chars[b % 31];
  return out.match(/.{4}/g).join('-');
}

const badPassword = (p) => typeof p !== 'string' || p.length < 8 || p.length > 100;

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
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    const have = new Set(this.sql.exec("SELECT name FROM pragma_table_info('users')").toArray().map((c) => c.name));
    if (!have.has('seen')) this.sql.exec('ALTER TABLE users ADD COLUMN seen INTEGER');
    if (!have.has('disabled')) this.sql.exec('ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0');
    this.admins = new Set((env.ADMIN_USERS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  }

  // New accounts are allowed unless an admin has switched them off.
  signUpsOpen() {
    return this.one("SELECT value FROM settings WHERE key = 'signups'")?.value !== 'off';
  }

  setting(key, value) {
    this.sql.exec('INSERT INTO settings VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);
  }

  rules() {
    const saved = this.one("SELECT value FROM settings WHERE key = 'rules'");
    return cleanRules(saved && JSON.parse(saved.value));
  }

  isAdmin(name) {
    return this.admins.has(name.toLowerCase());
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
    if (!this.signUpsOpen()) return { error: 'New accounts are turned off right now.' };
    if (typeof name !== 'string' || !/^[A-Za-z0-9_]{3,16}$/.test(name)) return { error: 'Usernames are 3 to 16 letters, numbers or underscores.' };
    if (badPassword(password)) return { error: 'Passwords need at least 8 characters.' };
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
    if (await this.adminReset(user, password)) return this.newSession(user.id);
    const hash = await hashPassword(password, user.salt);
    if (!crypto.subtle.timingSafeEqual(encoder.encode(hash), encoder.encode(user.hash))) return wrong;
    // Looked up again: it may have changed while the password was being checked.
    const now = this.one('SELECT hash, disabled FROM users WHERE id = ?', user.id);
    if (now?.hash !== user.hash) return wrong;
    if (now.disabled) return { error: 'This account has been turned off.' };
    return this.newSession(user.id);
  }

  // The way back in for an admin who forgot their password: whoever controls the
  // Cloudflare account sets the ADMIN_RESET_PASSWORD secret, then signs in with
  // it. That makes it the real password, and each value only works once.
  async adminReset(user, password) {
    const secret = this.env.ADMIN_RESET_PASSWORD;
    if (!secret || secret.length < 12 || !this.isAdmin(user.name)) return false;
    if ((await sha256(password)) !== (await sha256(secret))) return false;
    const [salt, used] = this.one("SELECT value FROM settings WHERE key = 'reset-used'")?.value.split(':') ?? [];
    if (used && (await hashPassword(secret, salt)) === used) return false;
    const fresh = randomHex(16);
    const mark = `${fresh}:${await hashPassword(secret, fresh)}`;
    if (!(await this.setPassword(user.id, password, user.hash))) return false;
    this.setting('reset-used', mark);
    this.sql.exec('DELETE FROM sessions WHERE user = ?', user.id);
    return true;
  }

  async newSession(id) {
    const token = randomHex(32);
    const hashed = await sha256(token);
    this.sql.exec('DELETE FROM sessions WHERE expires < ?', Date.now());
    this.sql.exec('INSERT INTO sessions VALUES (?, ?, ?)', hashed, id, Date.now() + SESSION_MS);
    this.sql.exec('UPDATE users SET seen = ? WHERE id = ?', Date.now(), id);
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
    if (!id) return null;
    this.sql.exec('UPDATE users SET seen = ? WHERE id = ?', Date.now(), id);
    return this.profile(id);
  }

  async changePassword(token, current, password) {
    const id = await this.userId(token);
    if (!id) return { error: 'Sign in again first.' };
    if (badPassword(password)) return { error: 'Passwords need at least 8 characters.' };
    if (!this.allowed(`change:${id}`, PER_IP)) return { error: 'Too many tries. Wait 15 minutes.' };
    const user = this.one('SELECT salt, hash FROM users WHERE id = ?', id);
    if (typeof current !== 'string' || current.length > 100 || (await hashPassword(current, user.salt)) !== user.hash) {
      return { error: 'Your current password is wrong.' };
    }
    const keep = await sha256(token);
    if (!(await this.setPassword(id, password, user.hash))) return { error: 'Your password was just changed. Sign in again.' };
    this.sql.exec('DELETE FROM sessions WHERE user = ? AND token <> ?', id, keep);
    return { me: this.profile(id) };
  }

  // With `expected`, only replaces that exact old password.
  async setPassword(id, password, expected = null) {
    const salt = randomHex(16);
    const hash = await hashPassword(password, salt);
    return !!this.one('UPDATE users SET salt = ?1, hash = ?2 WHERE id = ?3 AND (?4 IS NULL OR hash = ?4) RETURNING id', salt, hash, id, expected);
  }

  // Everything the admin page does. Each call checks the caller is an admin.
  async admin(token, { action, id, search, page, rules } = {}) {
    const caller = token && this.one('SELECT id, name FROM users WHERE id = ?', await this.userId(token));
    if (!caller || !this.isAdmin(caller.name)) return { denied: true };
    if (action === 'list') return this.adminList(search, page);
    if (action === 'openSignUps' || action === 'closeSignUps') {
      this.setting('signups', action === 'openSignUps' ? 'on' : 'off');
      return { signUps: this.signUpsOpen() };
    }
    if (action === 'setRules') {
      this.setting('rules', JSON.stringify(cleanRules(rules)));
      return { rules: this.rules() };
    }

    const user = typeof id === 'string' && this.one('SELECT id, name FROM users WHERE id = ?', id);
    if (!user) return { error: 'That account no longer exists.' };
    if (this.isAdmin(user.name) && action !== 'resetStats') return { error: 'Admin accounts can’t be changed here.' };
    switch (action) {
      case 'resetPassword': {
        const password = temporaryPassword();
        await this.setPassword(id, password);
        this.sql.exec('DELETE FROM sessions WHERE user = ?', id);
        this.sql.exec('DELETE FROM attempts WHERE who = ?', `name:${user.name.toLowerCase()}`);
        return { password };
      }
      case 'signOut':
        this.sql.exec('DELETE FROM sessions WHERE user = ?', id);
        return {};
      case 'disable':
        this.sql.exec('UPDATE users SET disabled = 1 WHERE id = ?', id);
        this.sql.exec('DELETE FROM sessions WHERE user = ?', id);
        return {};
      case 'enable':
        this.sql.exec('UPDATE users SET disabled = 0 WHERE id = ?', id);
        return {};
      case 'resetStats':
        this.sql.exec('DELETE FROM results WHERE user = ?', id);
        this.sql.exec('UPDATE users SET streak = 0, best = 0 WHERE id = ?', id);
        return {};
      case 'delete':
        for (const [table, key] of [['results', 'user'], ['sessions', 'user'], ['users', 'id']]) this.sql.exec(`DELETE FROM ${table} WHERE ${key} = ?`, id);
        return {};
      default: return { error: 'Unknown action.' };
    }
  }

  adminList(search, page) {
    const find = typeof search === 'string' ? search.trim().slice(0, 16) : '';
    const offset = (Number.isInteger(page) && page > 0 ? page : 0) * PAGE;
    const week = Date.now() - 7 * 24 * 60 * 60_000;
    const users = this.sql.exec(`
      SELECT id, name, created, seen, disabled, best,
        (SELECT COALESCE(SUM(played), 0) FROM results WHERE user = users.id) AS played,
        (SELECT COALESCE(SUM(won), 0) FROM results WHERE user = users.id) AS won,
        (SELECT COUNT(*) FROM sessions WHERE user = users.id AND expires > ?) AS devices
      FROM users WHERE instr(lower(name), lower(?)) > 0 ORDER BY created DESC, id LIMIT ? OFFSET ?`, Date.now(), find, PAGE + 1, offset).toArray();
    return {
      signUps: this.signUpsOpen(),
      rules: this.rules(),
      totals: this.one(`
        SELECT COUNT(*) AS accounts, COALESCE(SUM(created > ?1), 0) AS fresh, COALESCE(SUM(seen > ?1), 0) AS active,
          (SELECT COALESCE(SUM(played), 0) FROM results) AS played FROM users`, week),
      more: users.length > PAGE,
      users: users.slice(0, PAGE).map((u) => ({ ...u, disabled: !!u.disabled, admin: this.isAdmin(u.name) })),
    };
  }

  profile(id) {
    const user = this.one('SELECT name, streak, best FROM users WHERE id = ?', id);
    if (!user) return null;
    const modes = Object.fromEntries(MODES.map((m) => [m, { played: 0, won: 0 }]));
    for (const r of this.sql.exec('SELECT mode, played, won FROM results WHERE user = ?', id)) modes[r.mode] = { played: r.played, won: r.won };
    return { ...user, modes, admin: this.isAdmin(user.name) };
  }

  // Usernames are only shown to other people with an account.
  async leaderboard(token) {
    if (!(await this.userId(token))) return null;
    return this.sql.exec(`
      SELECT name, SUM(won) AS won, SUM(played) AS played FROM results JOIN users ON users.id = results.user
      WHERE disabled = 0 GROUP BY users.id HAVING SUM(won) > 0 ORDER BY won DESC, played, name LIMIT 10`).toArray();
  }

  async record(results) {
    this.ctx.storage.transactionSync(() => {
      for (const { user, mode, won } of results) {
        if (!this.one('SELECT id FROM users WHERE id = ?', user)) continue; // deleted mid-round
        const w = won ? 1 : 0;
        this.sql.exec(
          'INSERT INTO results VALUES (?, ?, 1, ?) ON CONFLICT (user, mode) DO UPDATE SET played = played + 1, won = won + excluded.won', user, mode, w,
        );
        this.sql.exec('UPDATE users SET streak = CASE WHEN ?1 THEN streak + 1 ELSE 0 END, best = MAX(best, CASE WHEN ?1 THEN streak + 1 ELSE 0 END) WHERE id = ?2', w, user);
      }
    });
  }
}
