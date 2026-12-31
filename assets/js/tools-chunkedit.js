/* 区块视图：不再单独做入口，而是在 LevelDB 查看器里点任意「区块 / 子区块」行直接展开。 (Chunk view: no separate entry any more; clicking any "chunk / subchunk" row in the LevelDB viewer expands it in place.)
 * 展开的区域就长在查看器那一页里（#structureView 内），带返回键回到键列表。（* The expanded area grows inside that viewer page (#structureView) with a back button to the key list.）
 * 编辑器本体仍是 tools/chunkedit，通过 postMessage 把当前存档的整包字节递进去，（* The editor itself is still tools/chunkedit; the whole save's bytes are posted in via postMessage,）
 * 所以不需要用户再选一次文件，也不会复制一份存档。（* so the user never picks a file again and no copy of the save is made.） */
(function () {
  if (window.mctOpenChunkEdit) return;

  var CSS = '' +
    '#mctCEPane{position:fixed;inset:0;z-index:2147480200;background:var(--bg2,#0b0f15);display:flex;flex-direction:column;' +
    'border:1px solid rgba(255,255,255,.09);border-radius:12px;overflow:hidden}' +
    '#mctCEPane.hide{display:none}' +
    '#mctCEPane .mctce-bar{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:8px 10px;' +
    'background:var(--panel3,#111722);border-bottom:1px solid rgba(255,255,255,.08);color:var(--fg,#e8ecf5);' +
    'font:12px/1.2 system-ui,-apple-system,sans-serif;flex-wrap:wrap}' +
    '#mctCEPane .mctce-bar b{font-weight:600}' +
    '#mctCEPane .mctce-warn{color:#ffb3a5;font-size:11px}' +
    '#mctCEPane .mctce-sp{flex:1 1 auto}' +
    '#mctCEPane button{background:var(--hover,#1c2533);border:0;color:var(--fg,#e8ecf5);border-radius:8px;padding:7px 11px;' +
    'font:12px/1 system-ui,sans-serif;cursor:pointer}' +
    '#mctCEPane iframe{flex:1 1 auto;width:100%;border:0;background:var(--bg2,#0b0f15)}';

  var style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  function pane() { return document.getElementById('mctCEPane'); }
  function host() { return document.getElementById('structureView') || document.body; }

  function ensurePane() {
    var box = pane();
    if (box) return box;
    var parent = host();
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    box = document.createElement('div');
    box.id = 'mctCEPane';
    box.innerHTML =
      '<div class="mctce-bar">' +
        '<b class="mctce-title">区块</b>' +
        '<span class="mctce-warn">直接改存档区块 · 先备份</span>' +
        '<span class="mctce-sp"></span>' +
        '<button class="mctce-back" type="button">返回键列表</button>' +
      '</div>' +
      '<iframe title="chunk"></iframe>';
    parent.appendChild(box);
    box.querySelector('.mctce-back').addEventListener('click', close);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') close();
    });
    return box;
  }

  function close() {
    var box = pane();
    if (box) box.classList.add('hide');
  }

  function setTitle(text) {
    var b = pane();
    var t = b && b.querySelector('.mctce-title');
    if (t) t.textContent = text;
  }

  var seq = 0;

  window.mctOpenChunkEdit = function (opts) {
    opts = opts || {};
    var studio = window.MCStudio;
    if (!studio || !studio.archive) {
      if (studio && studio.toast) studio.toast('先打开一个存档，再点区块');
      return;
    }
    var box = ensurePane();
    box.classList.remove('hide');
    setTitle(opts.label || ('区块 (' + (opts.x | 0) + ',' + (opts.z | 0) + ')'));

    var frame = box.querySelector('iframe');
    var token = ++seq;
    var label = opts.label || (opts.y === undefined || opts.y === null
      ? '区块 (' + opts.x + ',' + opts.z + ')'
      : '子区块 (' + opts.x + ',' + opts.z + ') y=' + opts.y);

    function send() {
      var bytes = null;
      try { bytes = studio.exportBytes(); } catch (e) { bytes = null; }
      if (!bytes) {
        if (studio.toast) studio.toast('读不到当前存档字节');
        return;
      }
      frame.contentWindow.postMessage({
        type: 'mct-world',
        token: token,
        name: studio.getName ? studio.getName() : 'world',
        bytes: bytes,
        x: opts.x | 0,
        y: opts.y === undefined ? null : (opts.y | 0),
        z: opts.z | 0,
        label: label,
        locale: (function () { try { if (window.MCT_LANG) return window.MCT_LANG.resolved(); } catch (e) { } try { return localStorage.getItem('mcbeLang') || 'zh_CN'; } catch (e) { return 'zh_CN'; } })(),
        langEn: (window.MCBE_LANG || {}).en_US || null,
        langTw: (window.MCBE_LANG || {}).zh_TW || null,
        lang: (function (loc) { try { return (window.MCBE_LANG || {})[loc] || null; } catch (e) { return null; } })((function () { try { if (window.MCT_LANG) return window.MCT_LANG.resolved(); } catch (e) { } try { return localStorage.getItem('mcbeLang') || 'zh_CN'; } catch (e) { return 'zh_CN'; } })()),
      }, '*');
    }

    if (frame.dataset.ready === '1') {
      send();
    } else {
      frame.addEventListener('load', function once() {
        frame.removeEventListener('load', once);
        frame.dataset.ready = '1';
        send();
      });
      frame.src = 'tools/chunkedit/index.html?embed=1&v=1.2.9.7';
    }
  };

  window.mctCloseChunkEdit = close;

  /* ---- 接管 LevelDB 查看器里的区块行 ---- (---- take over the chunk rows in the LevelDB viewer ----) */
  function parseRow(text) {
    var sub = /子区块\s*\((-?\d+)\s*,\s*(-?\d+)\)\s*y\s*=\s*(-?\d+)(?![.\d])/.exec(text);
    if (sub) return { x: +sub[1], z: +sub[2], y: +sub[3], label: '子区块 (' + sub[1] + ',' + sub[2] + ') y=' + sub[3] };
    var chunk = /(^|[^子])区块\s*\((-?\d+)\s*,\s*(-?\d+)\)/.exec(text);
    if (chunk) return { x: +chunk[2], z: +chunk[3], y: undefined, label: '区块 (' + chunk[2] + ',' + chunk[3] + ')' };
    return null;
  }

  document.addEventListener('click', function (event) {
    var row = event.target && event.target.closest ? event.target.closest('.dbrow') : null;
    if (!row) return;
    var list = document.getElementById('dbList');
    if (!list || !list.contains(row)) return;
    var cell = row.firstElementChild || row;
    var text = (cell.textContent || '').replace(/\s+/g, ' ').replace(/\s*[\d.]+\s*[KMG]?B\s*$/i, '').trim();
    var hit = parseRow(text);
    if (!hit) return;
    event.preventDefault();
    event.stopPropagation();
    window.mctOpenChunkEdit(hit);
  }, true);
})();
