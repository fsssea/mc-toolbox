import { json, preflight, db, ensureSchema } from './_acct.js';

/* GET /api/account/team —— 公开的官方团队名单。 (GET /api/account/team -- the public official team roster.)
   Exposes only ID / nickname / role, never the recovery code or any hash.
   Anyone can check this list to see whether an ID is on it and whether it is a founder. */
export async function onRequestOptions() { return preflight(); }

export async function onRequestGet({ env }) {
  const d = db(env);
  if (!d) return json({ error: 'not_configured' }, 503);
  await ensureSchema(d);
  const r = await d.prepare("SELECT id, name, role FROM accounts WHERE role <> '' ORDER BY created_at").all();
  const list = (r.results || []).map(function (x) {
    return { id: x.id, name: x.name, role: x.role || '' };
  });
  return json({ ok: true, list: list });
}
