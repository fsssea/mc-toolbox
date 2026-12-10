import { json, session, configured, FOUNDERS } from '../_lib.js';

export async function onRequestGet({ request, env }) {
  const cfg = configured(env);
  const s = await session(request, env);
  if (!s) return json({ loggedIn: false, configured: cfg });
  return json({ loggedIn: true, configured: cfg, login: s.login, name: s.name, founder: FOUNDERS.includes(s.login) });
}
