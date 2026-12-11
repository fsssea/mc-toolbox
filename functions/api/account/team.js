import { json, preflight, db, ensureSchema } from './_acct.js';

/* GET /api/account/team —— 公开的官方团队名单。
   只暴露 ID / 昵称 / 身份，不含恢复码、不含哈希。
   任何人都能拿这个列表核对：某个 ID 在不在名单里、是不是创始人。 */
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
