/* 种子查询器：内嵌工具页浮层（结构与 js/tools-worldtext.js 同一套模式） (Seed viewer: embedded tool page overlay (same pattern as js/tools-worldtext.js)) */
(function () {
  if (window.mctOpenSeedMap) return;
  var z = 2147480100;

  var css = '' +
    '#mctSM{position:fixed;inset:0;z-index:' + z + ';background:var(--bg2,#0b0f15);display:flex;flex-direction:column}' +
    '#mctSM.hide{display:none}' +
    '#mctSM .mctsm-bar{height:44px;flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:0 12px;' +
    'background:var(--panel3,#111722);border-bottom:1px solid rgba(255,255,255,.08);color:var(--fg,#e8ecf5);font:13px/1 system-ui,sans-serif}' +
    '#mctSM .mctsm-bar b{font-weight:600;letter-spacing:.02em}' +
    '#mctSM .mctsm-credit{color:var(--sub,#8b93a7);font-size:11px}' +
    '#mctSM .mctsm-x{margin-left:auto;background:var(--hover,#1c2533);border:0;color:var(--fg,#e8ecf5);border-radius:8px;padding:7px 12px;' +
    'font:12px/1 system-ui,sans-serif;cursor:pointer}' +
    '#mctSM iframe{flex:1 1 auto;width:100%;border:0;background:var(--bg2,#0b0f15)}';

  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  var opened = false;
  window.mctOpenSeedMap = function () {
    var el = document.getElementById('mctSM');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mctSM';
      el.innerHTML =
        '<div class="mctsm-bar"><b>种子查询器</b>' +
        '<span class="mctsm-credit">结构 + 群系 + 3D 预览 · 基岩 &amp; Java</span>' +
        '<button class="mctsm-x" type="button">关闭</button></div>' +
        '<iframe title="种子查询器" src="tools/seedmap/index.html"></iframe>';
      document.body.appendChild(el);
      el.querySelector('.mctsm-x').addEventListener('click', close);
    }
    el.classList.remove('hide');
    if (!opened) {
      opened = true;
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') close();
      });
    }
  };

  function close() {
    var el = document.getElementById('mctSM');
    if (el) el.classList.add('hide');
  }
})();