import { json, setCookie, origin, gh, seal, TTL, COOKIE } from '../_lib.js';

export async function onRequestGet({ request, env }) {
  const u = new URL(request.url);
  const code = u.searchParams.get('code');
  const next = u.searchParams.get('state') || '/feedback/';
  if (!code) return json({ error: 'missing_code' }, 400);

  const tok = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: origin(request) + '/api/callback',
    }),
  }).then(r => r.json());

  if (!tok.access_token) return json({ error: 'exchange_failed', detail: tok }, 400);

  const me = await gh('/user', tok.access_token);
  const sealed = await seal({
    token: tok.access_token,
    login: me.login,
    name: me.name || me.login,
    exp: Date.now() + TTL * 1000,
  }, env.GITHUB_CLIENT_SECRET);

  return new Response(null, {
    status: 302,
    headers: { location: next, 'set-cookie': setCookie(sealed, TTL) },
  });
}
