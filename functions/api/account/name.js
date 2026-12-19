import { json, preflight, db, ensureSchema, normId, checkName, newCode, hashCode, PENDING_TTL } from './_acct.js';

/* POST /api/account/name —— 用昵称完成注册。 (POST /api/account/name -- complete registration with a nickname.)
   Nickname uniqueness comes from the unique index on accounts.name_key: concurrent submissions still let only one through. */
export async function onRequestOptions() { return preflight(); }

export async function onRequestPost({ request, env }) {
  const d = db(env);
  if (!d) return json({ error: 'not_configured' }, 503);
  await ensureSchema(d);

  let b;
  try { b = await request.json(); } catch (e) { return json({ error: 'bad_json' }, 400); }

  const id = normId(b.id);
  const ticket = String(b.ticket || '').replace(/[^0-9a-f]/gi, '');
  if (!id || ticket.length !== 24) return json({ error: 'bad_request' }, 400);

  const p = await d.prepare('SELECT id, ticket, platform, created_at FROM pending WHERE id = ?').bind(id).first();
  if (!p) return json({ error: 'no_pending', detail: '请先联网生成 ID' }, 409);
  if (String(p.ticket) !== ticket) return json({ error: 'ticket_mismatch' }, 409);
  if (Date.now() - Number(p.created_at) > PENDING_TTL) {
    try { await d.prepare('DELETE FROM pending WHERE id = ?').bind(id).run(); } catch (e) { }
    return json({ error: 'ticket_expired' }, 409);
  }

  const nc = checkName(b.name);
  if (nc.error) return json({ error: nc.error }, 400);

  const code = newCode();
  const codeHash = await hashCode(code, id);

  try {
    // D1 batch 在一个事务里跑：插账号 + 删占位，要么都成要么都不成 (The D1 batch runs in one transaction: insert the account and delete the placeholder, all or nothing)
    await d.batch([
      d.prepare('INSERT INTO accounts (id, name, name_key, code_hash, platform, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, nc.name, nc.key, codeHash, p.platform || '', Date.now()),
      d.prepare('DELETE FROM pending WHERE id = ?').bind(id),
    ]);
  } catch (e) {
    const msg = String(e.message || e);
    if (/name_key/i.test(msg) || /UNIQUE/i.test(msg)) return json({ error: 'name_taken', name: nc.name }, 409);
    if (/PRIMARY/i.test(msg)) return json({ error: 'id_taken' }, 409);
    return json({ error: 'db_error', detail: msg.slice(0, 200) }, 500);
  }

  return json({ ok: true, id, name: nc.name, code, platform: p.platform || '', role: '' });
}