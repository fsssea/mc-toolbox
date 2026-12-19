import { json, origin } from '../_lib.js';

// GET /api/login?next=/feedback/  → 跳 GitHub 授权 (GET /api/login?next=/feedback/  -> redirect to GitHub authorisation)
export async function onRequestGet({ request, env }) {
  const id = env.GITHUB_CLIENT_ID;
  if (!id) return json({ error: 'oauth_not_configured' }, 503);
  const u = new URL(request.url);
  const next = u.searchParams.get('next') || '/feedback/';
  const cb = origin(request) + '/api/callback';
  const target = 'https://github.com/login/oauth/authorize'
    + '?client_id=' + encodeURIComponent(id)
    + '&redirect_uri=' + encodeURIComponent(cb)
    + '&scope=' + encodeURIComponent('read:user public_repo')
    + '&state=' + encodeURIComponent(next);
  return Response.redirect(target, 302);
}
