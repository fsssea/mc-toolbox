// 公共工具：无状态签名 Cookie 会话（不依赖 KV）、GitHub API、JSON 响应 (Shared utilities: stateless signed-cookie sessions (no KV), GitHub API, JSON responses)
export const OWNER = 'fsssea';
export const REPO = 'mc-toolbox';
export const FOUNDERS = ['fsssea'];
export const COOKIE = 'mct_fb';
export const TTL = 60 * 60 * 24 * 30;

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64(buf) {
  return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  const pad = s.length % 4 ? 4 - (s.length % 4) : 0;
  return Uint8Array.from(atob(s + '='.repeat(pad)), c => c.charCodeAt(0));
}

async function key(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function seal(obj, secret) {
  const body = b64(enc.encode(JSON.stringify(obj)));
  const mac = await crypto.subtle.sign('HMAC', await key(secret), enc.encode(body));
  return body + '.' + b64(mac);
}

export async function unseal(str, secret) {
  if (!str || !secret) return null;
  const [body, mac] = str.split('.');
  if (!body || !mac) return null;
  const ok = await crypto.subtle.verify('HMAC', await key(secret), unb64(mac), enc.encode(body));
  if (!ok) return null;
  try { return JSON.parse(dec.decode(unb64(body))); } catch (e) { return null; }
}

export function setCookie(value, maxAge) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax` + (maxAge ? `; Max-Age=${maxAge}` : '; Max-Age=0');
}

export function getCookie(req, name) {
  const raw = req.headers.get('Cookie') || '';
  const m = raw.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? m[1] : null;
}

export function origin(req) { return new URL(req.url).origin; }

export async function gh(path, token, init = {}) {
  const r = await fetch('https://api.github.com' + path, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      'user-agent': 'mctoolbox-feedback',
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(init.headers || {}),
    },
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!r.ok) throw new Error('github ' + r.status + ': ' + (data && data.message ? data.message : String(text)).slice(0, 200));
  return data;
}

export async function session(req, env) {
  if (!env || !env.GITHUB_CLIENT_SECRET) return null;
  const raw = getCookie(req, COOKIE);
  const s = await unseal(raw, env.GITHUB_CLIENT_SECRET);
  if (!s || !s.token) return null;
  if (s.exp && s.exp < Date.now()) return null;
  return s;
}

export function configured(env) {
  return !!(env && env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);
}
