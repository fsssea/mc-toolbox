import { json, preflight, db, ensureSchema, newId, rateOk, clientIp, PENDING_TTL } from './_acct.js';

/* POST /api/account/new —— 生成一个尚未取昵称的账号 ID。 (POST /api/account/new -- generate an account ID without a nickname yet.)
   This step requires the network; the server assigns the ID and reserves it in the database, so clients cannot forge one. */
export async function onRequestOptions() { return preflight(); }

export async function onRequestGet() {
  return json({ ok: true, service: 'mctoolbox-account', version: 1, step: 'new' });
}

export async function onRequestPost({ request, env }) {
  const d = db(env);
  if (!d) return json({ error: 'not_configured', detail: 'D1 未绑定：按部署说明创建数据库并绑定 DB' }, 503);

  await ensureSchema(d);

  const ip = clientIp(request);
  if (!(await rateOk(d, ip))) return json({ error: 'rate_limited', retry: 3600 }, 429);

  let body = {};
  try { body = await request.json(); } catch (e) { }
  const platform = String(body.platform || '').slice(0, 32);

  // 顺手清掉过期的占位（没人取昵称的） (Also clear expired placeholders (never given a nickname))
  const cutoff = Date.now() - 24 * 3600 * 1000;
  try { await d.prepare('DELETE FROM pending WHERE created_at < ?').bind(cutoff).run(); } catch (e) { }

  for (let i = 0; i < 10; i++) {
    const id = newId();
    const ticket = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
    try {
      await d.prepare('INSERT INTO pending (id, ticket, platform, created_at) VALUES (?, ?, ?, ?)')
        .bind(id, ticket, platform, Date.now()).run();
      return json({ ok: true, id, ticket, ttl: PENDING_TTL });
    } catch (e) {
      // 主键冲突就换一个重来，其他错误往上抛 (On a primary-key conflict, try another; raise anything else)
      if (!/UNIQUE|PRIMARY/i.test(String(e.message || e))) {
        return json({ error: 'db_error', detail: String(e.message || e).slice(0, 200) }, 500);
      }
    }
  }
  return json({ error: 'id_exhausted' }, 500);
}