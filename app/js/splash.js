/* 启动动画：播放内嵌 boot.mp4（约 3.2 秒），播完淡出；启动本身不需要等待，所以不做最短停留。
   视频缺失/无法解码/自动播放被拦时直接跳过，不阻塞进入应用。 */
(function () {
  if (window.__mctSplash) return;
  window.__mctSplash = true;

  var css = '' +
    '#mctSplash{position:fixed;inset:0;z-index:2147482000;background:#0b0f15;display:flex;align-items:center;justify-content:center;' +
    'transition:opacity .35s ease,visibility .35s;}' +
    '#mctSplash.hide{opacity:0;visibility:hidden;pointer-events:none}' +
    '#mctSplash video{width:100%;height:100%;object-fit:contain;background:#0b0f15;display:block}' +
    '.mcts-skip{position:absolute;right:16px;bottom:14px;color:rgba(139,147,167,.75);font:12px/1 system-ui,sans-serif;' +
    'letter-spacing:.08em;pointer-events:none}' +
    '.mcts-loading, .mcts-loading body{background:#0b0f15;overflow:hidden}';

  var st = document.createElement('style');
  st.textContent = css;
  (document.head || document.documentElement).appendChild(st);

  function show() {
    document.documentElement.classList.add('mcts-loading');
    var el = document.createElement('div');
    el.id = 'mctSplash';
    var v = document.createElement('video');
    v.src = 'boot.mp4';
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.preload = 'auto';
    el.appendChild(v);
    var tip = document.createElement('div');
    tip.className = 'mcts-skip';
    tip.textContent = '点击跳过';
    el.appendChild(tip);
    (document.body || document.documentElement).appendChild(el);

    var done = false;
    var timer = null;
    function finish() {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      try { v.pause(); } catch (e) {}
      el.classList.add('hide');
      document.documentElement.classList.remove('mcts-loading');
      setTimeout(function () {
        if (el.parentNode) el.remove();
        try { v.removeAttribute('src'); v.load(); } catch (e) {}
        // 预热音效，避免第一次点击有延迟
        try {
          ['click', 'soft', 'open', 'toggle', 'success'].forEach(function (n) {
            var a = new Audio('sfx/' + n + '.ogg');
            a.preload = 'auto';
          });
        } catch (e) {}
      }, 400);
    }

    v.addEventListener('ended', finish);
    v.addEventListener('error', finish);
    el.addEventListener('pointerdown', finish, true);
    document.addEventListener('keydown', finish, true);
    // 3.2 秒视频 + 余量；任何异常都不该卡住启动
    timer = setTimeout(finish, 4200);

    var p = v.play();
    if (p && p.catch) p.catch(function () { finish(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show);
  else show();
})();
