import { json, preflight, db, ensureSchema, normId, hashCode } from './_acct.js';

/* POST /api/account/bind —— 在另一台设备上用 ID + 恢复码取回同一个账号。 (POST /api/account/bind -- recover the same account on another device with ID + recovery code.)
   This step also needs the network; once bound the account is kept locally and used offline as usual. */
export async function onRequestOptions() { return preflight(); }

export async function onRequestPost({ request, env }) {
  const d = db(env);
  if (!d) return json({ error: 'not_configured' }, 503);
  await ensureSchema(d);

  let b;
  try { b = await request.json(); } catch (e) { return json({ error: 'bad_json' }, 400); }

  const id = normId(b.id);
  const code = String(b.code || '').trim().toUpperCase();
  if (!id || !code) return json({ error: 'bad_request' }, 400);

  const row = await d.prepare('SELECT id, name, code_hash, created_at, role FROM accounts WHERE id = ?').bind(id).first();
  if (!row) return json({ error: 'no_account' }, 404);

  const h = await hashCode(code, id);
  if (h !== row.code_hash) return json({ error: 'bad_code' }, 401);

  return json({ ok: true, id: row.id, name: row.name, role: row.role || '', created_at: Number(row.created_at) });
}