/* 账号服务公共逻辑：ID 生成、昵称归一、恢复码、限流。 (Shared account service logic: ID generation, nickname normalisation, recovery code, rate limiting.)
   ID and nickname uniqueness rest entirely on D1 primary keys and unique indexes; the client has no say. */

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford Base32：去掉 I L O U，避免看错 (Crockford Base32: I L O U removed to avoid misreading)
const PENDING_TTL = 10 * 60 * 1000;                   // 生成 ID 后 10 分钟内必须取好昵称 (A nickname must be chosen within 10 minutes of generating an ID)
const RATE_LIMIT = 12;                                // 同一 IP 每小时最多生成 12 个 ID (At most 12 IDs per IP per hour)
const BANNED = ['官方', 'official', 'admin', 'administrator', 'system', '客服', 'support',
  'mctoolbox', 'mc工具箱', 'gm', 'root', 'null', 'undefined'];

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      ...headers,
    },
  });
}

export function preflight() {
  return new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-max-age': '86400',
    },
  });
}

/* ---------- ID ---------- */
// MCB-XXXX-XXXX，10 位有效字符 = 50 bit 随机；碰撞由主键冲突重试兜住 (MCB-XXXX-XXXX, 10 significant characters = 50 bits of randomness; collisions are handled by retrying on primary-key conflict)
export function newId() {
  const a = new Uint8Array(10);
  crypto.getRandomValues(a);
  let s = '';
  for (let i = 0; i < 10; i++) s += ALPHABET[a[i] % 32];
  return 'MCB-' + s.slice(0, 4) + '-' + s.slice(4);
}

export function normId(v) {
  const s = String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  // MCB + 4 + 6 = 13 位有效字符；也接受只输入后 10 位 (MCB + 4 + 6 = 13 significant characters; entering only the last 10 also works)
  let m = /^MCB([0-9A-Z]{4})([0-9A-Z]{6})$/.exec(s);
  if (m) return 'MCB-' + m[1] + '-' + m[2];
  m = /^([0-9A-Z]{4})([0-9A-Z]{6})$/.exec(s);
  if (m) return 'MCB-' + m[1] + '-' + m[2];
  return '';
}

/* ---------- 昵称 ---------- (---------- nickname ----------) */
// 归一化：NFKC（全角转半角）→ 去掉零宽与不可见 → 折叠空白 → 小写 (Normalisation: NFKC (full-width to half-width) -> strip zero-width and invisible characters -> collapse whitespace -> lowercase)
export function normName(v) {
  let s = String(v || '').normalize('NFKC');
  s = s.replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '');
  s = s.replace(/[\u0000-\u001F\u007F]/g, '');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

export function nameKey(v) {
  return normName(v).toLocaleLowerCase('en-US');
}

export function checkName(raw) {
  const name = normName(raw);
  const chars = Array.from(name);
  if (chars.length < 2) return { error: 'name_short' };
  if (chars.length > 16) return { error: 'name_long' };
  if (!/[\p{L}\p{N}]/u.test(name)) return { error: 'name_invalid' };
  if (/[\u0000-\u001F<>\\/]/.test(name)) return { error: 'name_invalid' };
  const key = nameKey(name);
  for (const b of BANNED) if (key === b || key.includes(b)) return { error: 'name_reserved' };
  return { name, key };
}

/* ---------- 恢复码 ---------- (---------- recovery code ----------) */
export function newCode() {
  const a = new Uint8Array(10);
  crypto.getRandomValues(a);
  let s = '';
  for (let i = 0; i < 10; i++) s += ALPHABET[a[i] % 32];
  return s.slice(0, 5) + '-' + s.slice(5);
}

export async function hashCode(code, id) {
  const t = new TextEncoder().encode('mct-acct|' + id + '|' + String(code || '').toUpperCase().replace(/[^0-9A-Z]/g, ''));
  const h = await crypto.subtle.digest('SHA-256', t);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* ---------- D1 ---------- */
export function db(env) {
  return env && env.DB ? env.DB : null;
}

export async function ensureSchema(d) {
  await d.batch([
    d.prepare(`CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_key TEXT NOT NULL UNIQUE,
      code_hash TEXT NOT NULL,
      platform TEXT,
      created_at INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT ''
    )`),
    d.prepare(`CREATE TABLE IF NOT EXISTS pending (
      id TEXT PRIMARY KEY,
      ticket TEXT NOT NULL,
      platform TEXT,
      created_at INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT ''
    )`),
    d.prepare(`CREATE TABLE IF NOT EXISTS rate (
      k TEXT PRIMARY KEY,
      n INTEGER NOT NULL,
      t INTEGER NOT NULL
    )`),
  ]);
  // 老库补 role 列（已存在会抛错，忽略即可） (Add the role column to old databases (it throws when already present; ignore that))
  try {
    await d.prepare("ALTER TABLE accounts ADD COLUMN role TEXT NOT NULL DEFAULT ''").run();
  } catch (e) { }
  return true;
}

export async function rateOk(d, ip) {
  const now = Date.now();
  const k = 'reg|' + ip;
  const row = await d.prepare('SELECT n, t FROM rate WHERE k = ?').bind(k).first();
  if (!row || now - row.t > 3600 * 1000) {
    await d.prepare('INSERT INTO rate (k, n, t) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = 1, t = ?').bind(k, now, now).run();
    return true;
  }
  if (row.n >= RATE_LIMIT) return false;
  await d.prepare('UPDATE rate SET n = n + 1 WHERE k = ?').bind(k).run();
  return true;
}

export function clientIp(request) {
  return request.headers.get('cf-connecting-ip') || request.headers.get('x-real-ip') || 'unknown';
}

export { PENDING_TTL };