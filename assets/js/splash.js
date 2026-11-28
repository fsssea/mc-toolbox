/* 启动动画：Logo 缩放 + 环形脉冲 + 进度条，加载完成后淡出。 */
(function () {
  if (window.__mctSplash) return;
  window.__mctSplash = true;

  var css = '' +
    '#mctSplash{position:fixed;inset:0;z-index:2147482000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;' +
    'background:radial-gradient(1200px 800px at 50% 30%,#1d2430 0%,#0b0f15 70%);color:#e8ecf5;' +
    'font:14px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;transition:opacity .45s ease,visibility .45s;}' +
    '#mctSplash.hide{opacity:0;visibility:hidden;pointer-events:none}' +
    '.mcts-loading, .mcts-loading body{background:#0b0f15;overflow:hidden}'+
    '.mcts-ring{position:absolute;width:172px;height:172px;border-radius:50%;border:2px solid rgba(122,208,123,.35);' +
    'animation:ringPulse 1.8s ease-out infinite}' +
    '.mcts-ring.d2{animation-delay:.6s;border-color:rgba(243,181,74,.3)}' +
    '.mcts-logo{width:132px;height:132px;border-radius:32px;box-shadow:0 18px 40px rgba(0,0,0,.45);' +
    'animation:logoIn .9s cubic-bezier(.2,.75,.25,1) both}' +
    '.mcts-name{font-weight:700;letter-spacing:.06em;font-size:17px;animation:fadeUp .8s .15s both}' +
    '.mcts-sub{color:#8b93a7;font-size:12px;letter-spacing:.14em;text-transform:uppercase;animation:fadeUp .8s .3s both}' +
    '.mcts-bar{width:170px;height:3px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden;margin-top:4px}' +
    '.mcts-bar i{display:block;height:100%;width:40%;border-radius:3px;background:linear-gradient(90deg,#5bb85b,#f3b54a);' +
    'animation:barMove 1.4s ease-in-out infinite}' +
    '@keyframes logoIn{0%{transform:scale(.86) translateY(10px);opacity:0}100%{transform:scale(1) translateY(0);opacity:1}}' +
    '@keyframes fadeUp{0%{opacity:0;transform:translateY(6px)}100%{opacity:1;transform:none}}' +
    '@keyframes ringPulse{0%{transform:scale(.9);opacity:.8}100%{transform:scale(1.35);opacity:0}}' +
    '@keyframes barMove{0%{transform:translateX(-110%)}100%{transform:translateX(300%)}}';

  var st = document.createElement('style');
  st.textContent = css;
  (document.head || document.documentElement).appendChild(st);

  function show() {
    document.documentElement.classList.add('mcts-loading');
    var el = document.createElement('div');
    el.id = 'mctSplash';
    el.innerHTML =
      '<div style="position:relative;display:flex;align-items:center;justify-content:center">' +
      '<div class="mcts-ring"></div><div class="mcts-ring d2"></div>' +
      '<img class="mcts-logo" src="icon-512.png" alt="">' +
      '</div>' +
      '<div class="mcts-name">MC工具箱</div>' +
      '<div class="mcts-sub">Classic · Offline Toolkit</div>' +
      '<div class="mcts-bar"><i></i></div>';
    (document.body || document.documentElement).appendChild(el);
    var t0 = Date.now();
    function hide() {
      var left = Math.max(0, 1200 - (Date.now() - t0));
      setTimeout(function () {
        el.classList.add('hide');
        document.documentElement.classList.remove('mcts-loading');
        setTimeout(function () { if (el.parentNode) el.remove(); }, 600);
      }, left);
    }
    if (document.readyState === 'complete') hide();
    else window.addEventListener('load', hide, { once: true });
    setTimeout(function () { if (!el.classList.contains('hide')) hide(); }, 4000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show);
  else show();
})();
