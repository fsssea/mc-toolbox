import { json, preflight, db, ensureSchema, checkName } from './_acct.js';

/* GET /api/account/check?name=xxx —— 昵称是否还能用（输入时实时提示，不占号）。 (GET /api/account/check?name=xxx -- whether a nickname is still free (live hint while typing, no reservation).) */
export async function onRequestOptions() { return preflight(); }

export async function onRequestGet({ request, env }) {
  const d = db(env);
  const u = new URL(request.url);
  const nc = checkName(u.searchParams.get('name') || '');
  if (nc.error) return json({ ok: true, free: false, error: nc.error });
  if (!d) return json({ ok: true, free: false, error: 'not_configured' }, 503);
  await ensureSchema(d);
  const row = await d.prepare('SELECT id FROM accounts WHERE name_key = ?').bind(nc.key).first();
  return json({ ok: true, free: !row, name: nc.name });
}
