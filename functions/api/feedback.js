import { json, session, gh, OWNER, REPO } from '../_lib.js';

const LABELS = { bug: 'bug', reg: 'regression', compat: 'compatibility', idea: 'enhancement', other: 'feedback' };

export async function onRequestPost({ request, env }) {
  const s = await session(request, env);
  if (!s) return json({ error: 'login_required' }, 401);

  let b;
  try { b = await request.json(); } catch (e) { return json({ error: 'bad_json' }, 400); }
  const title = String(b.title || '').trim();
  const desc = String(b.desc || '').trim();
  if (!title || !desc) return json({ error: 'empty' }, 400);
  if (title.length > 200 || desc.length > 20000) return json({ error: 'too_long' }, 400);

  const type = LABELS[b.type] ? b.type : 'bug';
  const body = [
    '### ' + (b.typeLabel || type),
    '',
    '- Reporter: @' + s.login + (s.name ? ' (' + s.name + ')' : ''),
    '- Version: ' + String(b.version || '').slice(0, 40),
    '- Platform: ' + String(b.platform || '').slice(0, 40),
    '- Public: ' + (b.public ? 'yes' : 'no'),
    '',
    String(b.body || desc).slice(0, 20000),
    '',
    '---',
    '_Reported through the official feedback center while signed in as @' + s.login + '._',
  ].join('\n');

  try {
    const issue = await gh(`/repos/${OWNER}/${REPO}/issues`, s.token, {
      method: 'POST',
      body: JSON.stringify({ title: title.slice(0, 200), body, labels: [LABELS[type]] }),
    });
    return json({ ok: true, number: issue.number, url: issue.html_url });
  } catch (e) {
    return json({ error: 'github_failed', detail: String(e.message || e) }, 502);
  }
}
