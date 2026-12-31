/* 扩展工坊：内嵌工具页浮层（与 js/tools-seedmap.js 同一套模式） (Extension studio: embedded tool page overlay (same pattern as js/tools-seedmap.js)) */
(function () {
  if (window.mctOpenDevStudio) return;
  var z = 2147480110;

  var css = '' +
    '#mctDS{position:fixed;inset:0;z-index:' + z + ';background:var(--bg2,#0b0f15);display:flex;flex-direction:column}' +
    '#mctDS.hide{display:none}' +
    '#mctDS .mctds-bar{height:44px;flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:0 12px;' +
    'background:var(--panel3,#111722);border-bottom:1px solid rgba(255,255,255,.08);color:var(--fg,#e8ecf5);font:13px/1 system-ui,sans-serif}' +
    '#mctDS .mctds-bar b{font-weight:600;letter-spacing:.02em}' +
    '#mctDS .mctds-credit{color:var(--sub,#8b93a7);font-size:11px}' +
    '#mctDS .mctds-x{margin-left:auto;background:var(--hover,#1c2533);border:0;color:var(--fg,#e8ecf5);border-radius:8px;padding:7px 12px;' +
    'font:12px/1 system-ui,sans-serif;cursor:pointer}' +
    '#mctDS iframe{flex:1 1 auto;width:100%;border:0;background:var(--bg2,#0b0f15)}';

  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  var opened = false;
  window.mctOpenDevStudio = function () {
    var el = document.getElementById('mctDS');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mctDS';
      el.innerHTML =
        '<div class="mctds-bar"><b>扩展工坊</b>' +
        '<span class="mctds-credit">可视化 / 代码 · 造完重启就生效</span>' +
        '<button class="mctds-x" type="button">关闭</button></div>' +
        '<iframe title="扩展工坊" src="tools/devstudio/index.html"></iframe>';
      document.body.appendChild(el);
      el.querySelector('.mctds-x').addEventListener('click', close);
    }
    el.classList.remove('hide');
    var fab = document.getElementById('mcdFab');
    if (fab) fab.style.display = 'none';
    if (!opened) {
      opened = true;
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') close();
      });
    }
  };

  function close() {
    var el = document.getElementById('mctDS');
    if (el) el.classList.add('hide');
    var fab = document.getElementById('mcdFab');
    if (fab) fab.style.display = '';
  }
})();