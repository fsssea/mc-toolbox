/* 把 level.dat 的「完整 NBT 编辑」整段搬进存档设置页里。 (Move the "full NBT editing" of level.dat into the save settings page.)
 *
 * 应用自己的 Os("level.dat") 会把完整编辑器渲染到 #structureView，并临时藏起（* The app's own Os("level.dat") renders the full editor into #structureView and temporarily hides）
 * #workspace。这里只做三件事：记下两个容器的显示状态、调一次 Os、把渲染出来的（* #workspace. This only does three things: remember the display state of both containers, call Os once,）
 * 列表 / 新增标签 / 保存 / 导出按钮搬进设置卡片，然后把显示状态改回去。（* move the rendered list / add-tag / save / export buttons into the settings card, then restore the display state.）
 * 保存和导出的逻辑完全没动，写回、.nbt、JSON 都还是原来的行为。（* Saving and exporting are untouched: write-back, .nbt and JSON behave exactly as before.） */
(function () {
  if (window.mctNbtInline) return;

  var CSS = '' +
    '#mctNbtBox{margin:14px 0 4px;border:1px solid rgba(255,255,255,.1);border-radius:12px;' +
    'background:#101620;padding:10px 12px 12px}' +
    '#mctNbtBox>h4{margin:0 0 4px;font-size:13px}' +
    '#mctNbtBox>p{margin:0 0 10px;color:#8b93a1;font-size:11.5px;line-height:1.5}' +
    '#mctNbtBox .edbar{margin-top:10px;display:flex;gap:8px;flex-wrap:wrap}' +
    '#mctNbtBox .form{margin-top:6px}' +
    '#lvFullNbt{display:none!important}';

  var busy = false;
  var timer = null;

  function style() {
    if (document.getElementById('mctNbtCss')) return;
    var s = document.createElement('style');
    s.id = 'mctNbtCss';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function harvest() {
    var btn = document.getElementById('lvFullNbt');
    if (!btn || typeof btn.onclick !== 'function') return false;
    if (document.getElementById('mctNbtBox')) return true;

    var sv = document.getElementById('structureView');
    var ws = document.getElementById('workspace');
    if (!sv || !ws) return false;

    var svPrev = sv.style.display;
    var wsPrev = ws.style.display;
    busy = true;
    try {
      btn.onclick();

      var list = sv.querySelector('#nbtRoot');
      if (!list) { sv.style.display = svPrev; ws.style.display = wsPrev; return false; }

      var box = document.createElement('div');
      box.id = 'mctNbtBox';
      var h = document.createElement('h4');
      h.textContent = '完整 NBT 编辑';
      var p = document.createElement('p');
      p.textContent = '天数、未睡觉计数和全部键值都在这里改；保存只写回压缩包里的 level.dat，导出才生成新文件。';
      box.appendChild(h);
      box.appendChild(p);
      box.appendChild(list);

      var addName = sv.querySelector('#nbtNewName');
      var addWrap = addName ? addName.closest('.form') : null;
      if (addWrap) box.appendChild(addWrap);

      var bar = document.createElement('div');
      bar.className = 'edbar';
      ['#nbtSave', '#nbtExport', '#nbtExportJson'].forEach(function (sel) {
        var b = sv.querySelector(sel);
        if (b) bar.appendChild(b);
      });
      if (bar.childNodes.length) box.appendChild(bar);

      sv.textContent = '';

      var row = btn.parentNode;
      if (row && row.parentNode) row.parentNode.insertBefore(box, row.nextSibling);
      else row.appendChild(box);

      sv.style.display = svPrev || 'none';
      ws.style.display = wsPrev || 'block';
      if (window.mctI18nNow) window.mctI18nNow(box);
      return true;
    } finally {
      busy = false;
    }
  }

  function tick() {
    if (busy) return;
    if (document.getElementById('mctNbtBox')) return;
    if (document.getElementById('lvFullNbt')) harvest();
  }

  function boot() {
    style();
    if (!timer) timer = setInterval(tick, 400);
  }

  window.mctNbtInline = harvest;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
