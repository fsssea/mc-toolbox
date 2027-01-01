/* 版本门禁：服务端 version.json 可永久停用指定版本（例如能绕过 API Key 的 1.2.1）。 (Version gate: version.json on the server can permanently disable specific versions (for example 1.2.1, which bypassed the API key).) */
(function () {
  var CUR = '1.3.0-beta24';
  var SRC = 'https://mctoolbox.pages.dev/version.json';
  function cmp(a, b) {
    var x = String(a).split('.'), y = String(b).split('.');
    for (var i = 0; i < 3; i++) {
      var d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }
  function txt(p) {
    var lang = '';
    try { if (window.MCT_LANG && window.MCT_LANG.resolved) lang = window.MCT_LANG.resolved().toLowerCase(); } catch (e) { }
    if (!lang) lang = (document.documentElement.lang || 'zh').toLowerCase();
    var m = p.message || {};
    if (/zh_tw|tw|hant/.test(lang) && m.zhHant) return m.zhHant;
    if (/^en_|^en$/.test(lang) && m.en) return m.en;
    if (/^ja/.test(lang) && m.ja) return m.ja;
    if (/^ko/.test(lang) && m.ko) return m.ko;
    return m.zh || '此版本已停止支持，请更新后继续使用。';
  }
  function block(p) {
    try {
      var root = document.getElementById('app') || document.body;
      var old = document.getElementById('verGate');
      if (old) old.remove();
      var d = document.createElement('div');
      d.id = 'verGate';
      d.setAttribute('role', 'alertdialog');
      d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#0b0d12;color:var(--fg,#e8ecf5);display:flex;align-items:center;justify-content:center;padding:24px;font:15px/1.7 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:center';
      d.innerHTML =
        '<div style="max-width:520px">' +
        '<div style="font-size:13px;letter-spacing:.18em;color:var(--sub,#8b93a7);margin-bottom:10px">VERSION ' + CUR + ' DISABLED</div>' +
        '<h2 style="font-size:22px;margin:0 0 12px">' + txt(p) + '</h2>' +
        '<p style="color:#aab3c5;margin:0 0 18px">' + ((p.detail && p.detail.zh) || '1.2.1 及更早版本允许扩展不填 API Key 直接调用收费接口，已停止支持。') + '</p>' +
        '<a href="' + ((p.updateUrl) || 'https://mctoolbox.pages.dev/dl/') + '" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#4c8dff;color:#fff;text-decoration:none;font-weight:600">下载 1.2.3</a>' +
        '<p style="color:#6f7a90;font-size:12px;margin-top:16px">' + ((p.contact) || '') + '</p>' +
        '</div>';
      document.body.appendChild(d);
      if (root && root.style) root.style.filter = 'grayscale(1) blur(2px)';
      document.addEventListener('keydown', function (e) { e.stopPropagation(); }, true);
      document.addEventListener('click', function (e) { if (d.contains(e.target)) return; e.stopPropagation(); e.preventDefault(); }, true);
    } catch (e) { }
  }
  function check() {
    if (typeof fetch !== 'function') return;
    fetch(SRC + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (p) {
        var blocked = (p.blocked || []).indexOf(CUR) >= 0;
        if (!blocked && p.minVersion && cmp(CUR, p.minVersion) < 0) blocked = true;
        if (blocked) block(p);
        else setTimeout(check, 6 * 3600 * 1000);
      })
      .catch(function () { setTimeout(check, 30 * 60 * 1000); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check);
  else check();
})();
