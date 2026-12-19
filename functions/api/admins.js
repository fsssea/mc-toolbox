import { json, session, gh, OWNER, REPO, FOUNDERS } from '../_lib.js';

// 管理员席位：候选人在仓库开一条 [admin] 申请 Issue； (Admin seats: a candidate opens an [admin] request Issue in the repository;)
// F1 与 F2 各留一条批准评论后才算生效（两人共用一个账号也可以，按 F1/F2 分别记）。 (it only takes effect after F1 and F2 each leave one approving comment (two people may share an account, recorded as F1/F2 separately).)
const SEATS = 10;

function loginOf(issue) {
  const m = /^\[admin\]\s*([A-Za-z0-9-]+)/.exec(issue.title || '');
  return m ? m[1] : null;
}

async function loadIssues(token) {
  const list = await gh(`/repos/${OWNER}/${REPO}/issues?state=all&per_page=100&labels=admin-application`, token || undefined)
    .catch(() => gh(`/repos/${OWNER}/${REPO}/issues?state=all&per_page=100`, token || undefined));
  return (list || []).filter(i => !i.pull_request && /^\[admin\]/.test(i.title || ''));
}

function approvals(issue) {
  const out = { f1: null, f2: null };
  // 评论需要单独拉；issue 对象里不含评论 (Comments must be fetched separately; the issue object does not include them)
  return out;
}

export async function onRequestGet({ request, env }) {
  const s = await session(request, env);
  const founder = !!(s && FOUNDERS.includes(s.login));
  // 未登录时不去打 GitHub（Cloudflare 出口 IP 共用，匿名调用会被限流）， (When not signed in, GitHub is not called (Cloudflare egress IPs are shared and anonymous calls get rate limited),)
  // 名册由静态 admins.json 提供，申请/审批列表只给已登录的创始人。 (the roster comes from a static admins.json, and request/approval lists are only shown to signed-in founders.)
  if (!s) return json({ seats: SEATS, founder: false, me: null, myApplication: null, pending: [], approved: [], full: false, anonymous: true });
  let issues = [];
  try { issues = await loadIssues(s.token); } catch (e) { return json({ error: 'github_failed', detail: String(e.message || e) }, 502); }

  const rows = [];
  for (const it of issues) {
    const login = loginOf(it);
    if (!login) continue;
    let comments = [];
    try {
      comments = await gh(`/repos/${OWNER}/${REPO}/issues/${it.number}/comments?per_page=100`, s && s.token);
    } catch (e) { comments = []; }
    const f1 = comments.find(c => FOUNDERS.includes(c.user && c.user.login) && /\bF1\b[^\n]*\b(approve|批准)/i.test(c.body || ''));
    const f2 = comments.find(c => FOUNDERS.includes(c.user && c.user.login) && /\bF2\b[^\n]*\b(approve|批准)/i.test(c.body || ''));
    rows.push({
      login,
      name: login,
      issue: it.number,
      url: it.html_url,
      appliedAt: new Date(it.created_at).getTime(),
      f1: f1 ? new Date(f1.created_at).getTime() : null,
      f2: f2 ? new Date(f2.created_at).getTime() : null,
    });
  }
  const approved = rows.filter(r => r.f1 && r.f2);
  const pending = rows.filter(r => !(r.f1 && r.f2));
  return json({
    seats: SEATS,
    founder,
    me: s.login,
    myApplication: rows.find(r => r.login === s.login) || null,
    pending: founder ? pending : pending.map(r => ({ login: r.login, issue: r.issue, f1: !!r.f1, f2: !!r.f2 })),
    approved: approved.map(r => ({ login: r.login, since: Math.max(r.f1, r.f2) })),
    full: approved.length >= SEATS,
  });
}

export async function onRequestPost({ request, env }) {
  const s = await session(request, env);
  if (!s) return json({ error: 'login_required' }, 401);

  let b = {};
  try { b = await request.json(); } catch (e) { b = {}; }
  const action = b.action;

  if (action === 'apply') {
    if (!FOUNDERS.includes(s.login)) {
      const issues = await loadIssues(s.token);
      const ok = issues.filter(i => /approved/i.test(i.state || '')).length;
      if (issues.length >= SEATS && !issues.some(i => loginOf(i) === s.login)) {
        return json({ error: 'seats_full' }, 409);
      }
    }
    try {
      const issue = await gh(`/repos/${OWNER}/${REPO}/issues`, s.token, {
        method: 'POST',
        body: JSON.stringify({
          title: `[admin] ${s.login}`,
          body: [
            `### 管理员申请`,
            ``,
            `- GitHub: @${s.login}`,
            `- 申请时间: ${new Date().toISOString()}`,
            ``,
            String(b.note || '').slice(0, 3000) || '（未填写说明）',
            ``,
            `---`,
            `创始人请各留一条评论：\`F1 approve\` 与 \`F2 approve\`。两条都出现后才写进名册。`,
          ].join('\n'),
        }),
      });
      return json({ ok: true, issue: issue.number, url: issue.html_url });
    } catch (e) {
      return json({ error: 'github_failed', detail: String(e.message || e) }, 502);
    }
  }

  if (!FOUNDERS.includes(s.login)) return json({ error: 'not_founder' }, 403);

  const issueNo = Number(b.issue);
  if (!issueNo) return json({ error: 'missing_issue' }, 400);

  if (action === 'approve') {
    const slot = b.slot === 'f2' ? 'F2' : 'F1';
    const issue = await gh(`/repos/${OWNER}/${REPO}/issues/${issueNo}`, s.token);
    const login = loginOf(issue);
    try {
      await gh(`/repos/${OWNER}/${REPO}/issues/${issueNo}/comments`, s.token, {
        method: 'POST',
        body: JSON.stringify({ body: `${slot} approve — ${new Date().toISOString().slice(0, 10)}\n\n@${login} 的席位由 ${slot} 批准，等待另一位创始人。` }),
      });
      return json({ ok: true, slot });
    } catch (e) {
      return json({ error: 'github_failed', detail: String(e.message || e) }, 502);
    }
  }

  if (action === 'revoke') {
    try {
      await gh(`/repos/${OWNER}/${REPO}/issues/${issueNo}/comments`, s.token, {
        method: 'POST',
        body: JSON.stringify({ body: `revoke — 席位撤销，评论说明原因。` }),
      });
      await gh(`/repos/${OWNER}/${REPO}/issues/${issueNo}`, s.token, {
        method: 'PATCH', body: JSON.stringify({ state: 'closed' }),
      });
      return json({ ok: true });
    } catch (e) {
      return json({ error: 'github_failed', detail: String(e.message || e) }, 502);
    }
  }

  return json({ error: 'unknown_action' }, 400);
}
