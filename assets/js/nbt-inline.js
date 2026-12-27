/* 把 level.dat 的「完整 NBT 编辑」整段搬进存档设置页里，并给每个键加上人话译名。
 * (Move the app's "full NBT editing" of level.dat into the save settings page and label every key.)
 *
 * 应用自己的 Os("level.dat") 会把完整编辑器渲染到 #structureView，并临时藏起 #workspace。这里做四件事：
 *   1. 记下两个容器的显示状态、调一次 Os、把渲染出来的列表 / 新增标签 / 保存 / 导出按钮搬进设置卡片；
 *   2. 给每一行键名下面插一行译名（译名语言可切换，33 种，官方语言文件里有的词条直接用官方的）；
 *   3. 导出的 JSON 里附带一张「键 → 译名」对照表（__labels），不破坏原来的键值结构；
 *   4. 保存 / .nbt 二进制的行为一个字没改，写回的还是原来的字节。
 *
 * (The app's own Os("level.dat") renders the editor into #structureView and hides #workspace. This script
 *  moves the rendered list / add-tag / save / export controls into the settings card, then adds a human
 *  readable label under every key (33 languages, official strings reused where they exist) and appends a
 *  key -> label table to the exported JSON. Saving and .nbt export keep byte-for-byte behaviour.) */
(function () {
  if (window.mctNbtInline) return;

  var LSK = 'mctNbtLabelLang';

  var CSS = '' +
    /* 全部走主题变量，深色 / 亮色主题都跟着变（everything uses the theme variables so light/dark both work） */
    '#mctNbtBox{margin:14px 0 4px;border:1px solid var(--line2);border-radius:12px;' +
    'background:var(--panel);padding:10px 12px 12px}' +
    '#mctNbtBox>h4{margin:0 0 4px;font-size:13px;color:var(--fg)}' +
    '#mctNbtBox>p{margin:0 0 10px;color:var(--sub);font-size:11.5px;line-height:1.5}' +
    '#mctNbtBox .edbar{margin-top:10px;display:flex;gap:8px;flex-wrap:wrap}' +
    '#mctNbtBox .form{margin-top:6px}' +
    '#lvFullNbt{display:none!important}' +
    /* 译名语言选择行 (label-language row) */
    '.mctNbl{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0 8px;padding:7px 9px;' +
    'border:1px solid var(--line3);border-radius:9px;background:var(--panel3)}' +
    '.mctNbl>b{font-size:11.5px;font-weight:500;color:var(--fg2)}' +
    '.mctNbl select{background:var(--code);color:var(--fg);border:1px solid var(--line2);' +
    'border-radius:7px;padding:4px 6px;font-size:11.5px;max-width:150px}' +
    '.mctNbl .mctNblSt{color:var(--muted);font-size:11px;flex:1 1 100%;line-height:1.4}' +
    /* 键名下面那行译名 (the label line under each key) */
    '#mctNbtBox .mctNbtLbl{display:block;margin:2px 0 0;font-size:10.5px;font-style:normal;' +
    'line-height:1.35;color:var(--muted2);word-break:break-word}' +
    '#mctNbtBox .mctNbtLbl.off{color:var(--muted3);opacity:.85}' +
    '.mctNbtTip{margin:6px 0 0;color:var(--muted);font-size:11px;line-height:1.5}';

  var busy = false;
  var timer = null;
  var mo = null;
  var paintTimer = null;

  function style() {
    if (document.getElementById('mctNbtCss')) return;
    var s = document.createElement('style');
    s.id = 'mctNbtCss';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  /* ---------------- 译名语言 (label language) ---------------- */
  function norm(loc) {
    var s = String(loc || '').trim();
    return s ? s.replace('-', '_') : 'zh_CN';
  }

  function curLoc() {
    try {
      var v = localStorage.getItem(LSK);
      if (v) return norm(v);
    } catch (e) {}
    try {
      var c = window.MCBE_EXTRA_I18N && window.MCBE_EXTRA_I18N.current;
      if (c) return norm(c);
    } catch (e) {}
    try {
      var l = localStorage.getItem('mcbeLang');
      if (l) return norm(l);
    } catch (e) {}
    return 'zh_CN';
  }

  function setLoc(loc) {
    try { localStorage.setItem(LSK, norm(loc)); } catch (e) {}
    load(loc);
  }

  /* 译名数据按需加载：不打开这个卡片就不下载，省内存 (load the label data only when the card opens) */
  function needLib(cb) {
    if (window.MCTNbtLabels) { cb(); return; }
    var root = window.MCVL_ROOT || '';
    var sc = document.createElement('script');
    sc.src = root + 'js/nbt-labels.js';
    sc.onload = function () { cb(); };
    sc.onerror = function () {
      status('译名数据没加载出来（可能是断网）：键名还显示原文，改值、保存、导出都照常');
    };
    document.head.appendChild(sc);
  }

  function fillLocales(sel) {
    var L = window.MCTNbtLabels;
    if (!L || !L.locales) return;
    var cur = curLoc();
    sel.textContent = '';
    for (var i = 0; i < L.locales.length; i++) {
      var op = document.createElement('option');
      op.value = L.locales[i].id;
      op.textContent = L.locales[i].name;
      if (L.locales[i].id === cur) op.selected = true;
      sel.appendChild(op);
    }
  }

  function load(loc) {
    var L = window.MCTNbtLabels;
    if (!L) return;
    status('取官方语言文件…（先用本机字典垫着，取到就换）');
    paint();   /* 先用手上有的译名立刻刷一遍，别让上一语言的名字晾在那儿 */
    L.ensure(loc).then(function (e) {
      var st = L.status(loc);
      var name = locName(loc);
      var srcTxt = st.src === 'own' ? '本机字典' : '官方语言文件 ' + (st.src || '');
      status(name + ' · 官方词条 ' + (st.hit || 0) + ' 条 · 其余按词义补 · ' + srcTxt);
      paint();
      if (e && e.src === 'own') {
        /* 拿不到官方文件（断网首启动）也说清楚，不装作成功 (be honest when offline) */
        status(name + ' · 没连上官方仓库，先用本机自带的简中 / 英文字典');
      }
    }, function () {
      status('译名取数失败，先用本机自带字典；不影响改值、保存和导出');
      paint();
    });
  }

  function locName(loc) {
    var L = window.MCTNbtLabels;
    if (!L || !L.locales) return loc;
    for (var i = 0; i < L.locales.length; i++) if (L.locales[i].id === loc) return L.locales[i].name;
    return loc;
  }

  function status(txt) {
    var el = document.getElementById('mctNbtLangSt');
    if (el) el.textContent = txt;
  }

  /* ---------------- 每一行插译名 (insert a label under each key) ---------------- */
  function directChild(el, cls) {
    if (!el || !el.children) return null;
    for (var i = 0; i < el.children.length; i++) {
      var c = el.children[i];
      if (c.classList && c.classList.contains(cls)) return c;
    }
    return null;
  }

  function keyOfRow(row) {
    var k = directChild(row, 'nbtk');
    if (!k) return '';
    var b = k.getElementsByTagName('b')[0];
    return b ? String(b.textContent || '').trim() : '';
  }

  function paint() {
    var root = document.getElementById('nbtRoot');
    var L = window.MCTNbtLabels;
    if (!root || !L) return;
    var loc = curLoc();
    var rows = root.getElementsByClassName('nbtr');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var key = keyOfRow(row);
      var old = directChild(row, 'mctNbtLbl');
      /* 列表下标的行（[0] [1]）不是键名，不标 (list indices are not keys) */
      if (!key || key.charAt(0) === '[') { if (old) old.parentNode.removeChild(old); continue; }
      var txt = L.text(key, loc);
      var official = !!txt;
      if (!txt) txt = L.prettify(key);
      if (!txt || txt === key) { if (old) old.parentNode.removeChild(old); continue; }
      if (!old) {
        old = document.createElement('i');
        old.className = 'mctNbtLbl';
        var kdiv = directChild(row, 'nbtk');
        row.insertBefore(old, kdiv ? kdiv.nextSibling : row.firstChild);
      }
      if (old.textContent !== txt) old.textContent = txt;
      old.classList.toggle('off', !official);
    }
  }

  function schedulePaint() {
    if (paintTimer) return;
    paintTimer = setTimeout(function () { paintTimer = null; paint(); }, 80);
  }

  function watch() {
    var root = document.getElementById('nbtRoot');
    if (!root) return;
    if (mo) { try { mo.disconnect(); } catch (e) {} }
    if (typeof MutationObserver === 'undefined') return;
    mo = new MutationObserver(function () { schedulePaint(); });
    mo.observe(root, { childList: true, subtree: true, characterData: true });
  }

  /* ---------------- 导出 JSON 带译名对照表 (append the key->label table) ---------------- */
  function hookExport() {
    var btn = document.getElementById('nbtExportJson');
    if (!btn || btn.__mctLabelHook) return;
    var orig = btn.onclick;
    if (typeof orig !== 'function') return;
    btn.__mctLabelHook = true;
    btn.onclick = function (ev) {
      var L = window.MCTNbtLabels;
      if (!L) return orig.call(this, ev);
      var loc = curLoc();
      var origStr = JSON.stringify;
      var done = false;
      JSON.stringify = function (v, r, sp) {
        var text = origStr.apply(JSON, arguments);
        /* 只动最外层那次 stringify（缩进 2、结果是对象），内部零碎调用不碰
           (only touch the outer pretty-print call, never the inner ones) */
        if (!done && sp === 2 && typeof text === 'string' && text.charAt(0) === '{') {
          done = true;
          try {
            var obj = JSON.parse(text);
            obj.__labels = L.collect(obj, loc);
            obj.__labelsLocale = loc;
            text = origStr(obj, null, 2);
          } catch (e) {}
        }
        return text;
      };
      var out;
      try {
        out = orig.call(this, ev);
      } finally {
        JSON.stringify = origStr;
      }
      return out;
    };
  }

  /* ---------------- 搬运 (harvest) ---------------- */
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

      /* 译名语言选择：默认跟界面语言，可以单独切成别的语言看译名
         (label language: defaults to the UI language, can be switched independently) */
      var bar2 = document.createElement('div');
      bar2.className = 'mctNbl';
      var cap = document.createElement('b');
      cap.textContent = '键译名 / Labels';
      var sel = document.createElement('select');
      sel.id = 'mctNbtLang';
      var cur = curLoc();
      var op0 = document.createElement('option');
      op0.value = cur;
      op0.textContent = cur;
      sel.appendChild(op0);
      sel.onchange = function () { setLoc(sel.value); };
      var st = document.createElement('span');
      st.className = 'mctNblSt';
      st.id = 'mctNbtLangSt';
      st.textContent = '正在准备译名…';
      bar2.appendChild(cap);
      bar2.appendChild(sel);
      bar2.appendChild(st);
      box.appendChild(bar2);

      box.appendChild(list);

      var addName = sv.querySelector('#nbtNewName');
      var addWrap = addName ? addName.closest('.form') : null;
      if (addWrap) box.appendChild(addWrap);

      var bar = document.createElement('div');
      bar.className = 'edbar';
      ['#nbtSave', '#nbtExport', '#nbtExportJson'].forEach(function (s) {
        var b = sv.querySelector(s);
        if (b) bar.appendChild(b);
      });
      if (bar.childNodes.length) box.appendChild(bar);

      var tip = document.createElement('p');
      tip.className = 'mctNbtTip';
      tip.textContent = '导出 JSON 会在文件末尾附一张键译名对照表（__labels），键和值一个字不改；.nbt 是游戏直接读的二进制格式，保持原样不带译名。';
      box.appendChild(tip);

      sv.textContent = '';

      var row = btn.parentNode;
      if (row && row.parentNode) row.parentNode.insertBefore(box, row.nextSibling);
      else row.appendChild(box);

      sv.style.display = svPrev || 'none';
      ws.style.display = wsPrev || 'block';
      if (window.mctI18nNow) window.mctI18nNow(box);

      hookExport();
      watch();
      needLib(function () {
        fillLocales(sel);
        sel.value = cur;
        load(cur);
      });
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
    /* 卡片在外面被重建时把观察者和译名重新挂上 (re-attach if the card is rebuilt) */
    document.addEventListener('mctnbtlabels:ready', function () { if (!busy) schedulePaint(); });
  }

  window.mctNbtInline = harvest;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
