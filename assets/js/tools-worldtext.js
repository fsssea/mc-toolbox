/* 文字索引（基岩存档）：内嵌工具页浮层。源码来自 zanesu154-rgb/MCBE-World-Editor（MIT）。 (Text index (Bedrock saves): embedded tool page overlay. Source from zanesu154-rgb/MCBE-World-Editor (MIT).) */
(function () {
  if (window.mctOpenWorldText) return;
  var z = 2147480000;

  var css = '' +
    '#mctWT{position:fixed;inset:0;z-index:' + z + ';background:var(--bg2,#0b0f15);display:flex;flex-direction:column}' +
    '#mctWT.hide{display:none}' +
    '#mctWT .mctwt-bar{height:44px;flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:0 12px;' +
    'background:var(--panel3,#111722);border-bottom:1px solid rgba(255,255,255,.08);color:var(--fg,#e8ecf5);font:13px/1 system-ui,sans-serif}' +
    '#mctWT .mctwt-bar b{font-weight:600;letter-spacing:.02em}' +
    '#mctWT .mctwt-credit{color:var(--sub,#8b93a7);font-size:11px}' +
    '#mctWT .mctwt-x{margin-left:auto;background:var(--hover,#1c2533);border:0;color:var(--fg,#e8ecf5);border-radius:8px;padding:7px 12px;' +
    'font:12px/1 system-ui,sans-serif;cursor:pointer}' +
    '#mctWT iframe{flex:1 1 auto;width:100%;border:0;background:var(--bg2,#0b0f15)}';

  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  var opened = false;
  window.mctOpenWorldText = function () {
    var el = document.getElementById('mctWT');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mctWT';
      el.innerHTML =
        '<div class="mctwt-bar"><b>文字索引</b>' +
        '<span class="mctwt-credit">基岩存档文字与坐标 · MIT · zanesu154-rgb</span>' +
        '<button class="mctwt-x" type="button">关闭</button></div>' +
        '<iframe title="文字索引" src="tools/worldtext/index.html"></iframe>';
      document.body.appendChild(el);
      el.querySelector('.mctwt-x').addEventListener('click', close);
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
    var el = document.getElementById('mctWT');
    if (el) el.classList.add('hide');
  }
})();
