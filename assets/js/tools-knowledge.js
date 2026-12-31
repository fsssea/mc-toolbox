/* 原版知识讲解专区：主界面弹出的全屏面板，内容全在 tools/knowledge 里。 (Vanilla knowledge zone: a full-screen panel opened from the main UI, all content in tools/knowledge.)
 * 只负责开/关和 iframe，不碰数据。（* It only handles opening / closing and the iframe and never touches data.） */
(function () {
  if (window.mctOpenKnowledge) return;

  var CSS = '' +
    '#mctKBPane{position:fixed;inset:0;z-index:2147480300;background:var(--bg2,#0b0f15);display:flex;flex-direction:column;' +
    'border:1px solid rgba(255,255,255,.09);border-radius:0;overflow:hidden}' +
    '#mctKBPane.hide{display:none}' +
    '#mctKBPane .mctkb-bar{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:8px 10px;' +
    'background:var(--panel3,#111722);border-bottom:1px solid rgba(255,255,255,.08);color:var(--fg,#e8ecf5);' +
    'font:12px/1.2 system-ui,-apple-system,sans-serif}' +
    '#mctKBPane .mctkb-bar b{font-weight:600}' +
    '#mctKBPane .mctkb-tag{font-size:10.5px;padding:1px 7px;border-radius:999px;' +
    'background:rgba(47,125,246,.16);color:var(--dir,#9dc0ff);border:1px solid rgba(47,125,246,.3)}' +
    '#mctKBPane .mctkb-sp{flex:1 1 auto}' +
    '#mctKBPane button{background:var(--hover,#1c2533);border:0;color:var(--fg,#e8ecf5);border-radius:8px;padding:7px 11px;' +
    'font:12px/1 system-ui,sans-serif;cursor:pointer}' +
    '#mctKBPane iframe{flex:1 1 auto;width:100%;border:0;background:var(--bg2,#0b0f15)}';

  var style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  function pane() { return document.getElementById('mctKBPane'); }

  function ensurePane() {
    var box = pane();
    if (box) return box;
    box = document.createElement('div');
    box.id = 'mctKBPane';
    box.className = 'hide';
    /* 标题和关闭都在页面自己身上，这里只留一个铺满的 iframe，免得两层栏 (The title and close button live in the page itself; only a full-bleed iframe is kept here so bars are not doubled) */
    box.innerHTML = '<iframe title="knowledge"></iframe>';
    document.body.appendChild(box);
    return box;
  }

  window.mctOpenKnowledge = function (opts) {
    var box = ensurePane();
    box.classList.remove('hide');
    var frame = box.querySelector('iframe');
    if (!frame.dataset.loaded) {
      frame.dataset.loaded = '1';
      frame.src = 'tools/knowledge/index.html?v=1.2.9.7';
    }
    return box;
  };

  window.mctCloseKnowledge = function () {
    var box = pane();
    if (box) box.classList.add('hide');
  };
})();