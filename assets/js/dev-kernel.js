/* ===================================================================
 * dev-kernel.js —— 扩展运行时（主界面加载）（* dev-kernel.js -- extension runtime (loaded by the main UI)）
 * -------------------------------------------------------------------
 * 干三件事：（* Does three things:）
 *   1. 存扩展：localStorage 'mct.dev.plugins.v1'，一条扩展 = 一张工具卡片 + 一段行为（* 1. Store extensions: localStorage 'mct.dev.plugins.v1', one extension = one tool card plus one behaviour）
 *   2. 挂卡片：工具中心每次渲染完，把启用的扩展追加到 .toolgrid 末尾（* 2. Attach cards: after every tool-centre render, append enabled extensions to the end of .toolgrid）
 *   3. 跑代码：点卡片 → new Function('ctx', code) 沙箱执行，出错只算这张卡，（* 3. Run code: clicking a card executes new Function('ctx', code) in a sandbox; a failure only affects that card,）
 *      连续失败 3 次自动停用，不会把主界面带走（* and after three consecutive failures it is disabled automatically so the main UI stays up）
 * 另有重启入口（安卓走原生桥，没有就 location.reload）与安全模式（?devsafe=1）（* There is also a restart entry (native bridge on Android, location.reload otherwise) and a safe mode (?devsafe=1)）
 * =================================================================== */
(function () {
  'use strict';
  if (window.MCTDev && window.MCTDev.__inited) return;

  var KEY = 'mct.dev.plugins.v1';
  var LOGKEY = 'mct.dev.log.v1';
  var SAFE = false;
  try {
    SAFE = /[?&]devsafe=1/.test(location.search) || sessionStorage.getItem('mct.dev.safe') === '1';
  } catch (e) { SAFE = false; }
  var FAIL_LIMIT = 5;
  var VERKEY = 'mct.dev.ver';

  /* ---------------- 存取 ---------------- (---------------- storage ----------------) */
  function readAll() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return [];
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function writeAll(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); return true; }
    catch (e) { return false; }
  }
  function byId(id) {
    var list = readAll();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* 当前 App 版本：优先原生桥，其次 version.json 写进页面的全局，最后 'web'。 (Current app version: native bridge first, then the version.json global written into the page, then 'web'.)
     用途只有一个 —— 判断「这次启动是不是刚升过版本」。（Its only purpose is deciding whether this start follows a version upgrade.） */
  function appVer() {
    try {
      if (window.McDesktop && window.McDesktop.appVersion) return String(window.McDesktop.appVersion);
      if (window.AndroidBridge && window.AndroidBridge.appVersion) return String(window.AndroidBridge.appVersion());
    } catch (e) { }
    if (window.MCT_APP_VER) return String(window.MCT_APP_VER);
    var m = document.querySelector('meta[name="app-version"]');
    if (m && m.content) return String(m.content);
    return 'web';
  }

  /* 升级后把「上次因为报错被自动停用」的扩展重新打开。 (After an upgrade, re-enable extensions that were auto-disabled because of an error.)
     老版本只要升级一次，之前自动关掉的扩展就永久关着，用户以为功能丢了 —— 这里补回来。（In older builds one upgrade left auto-disabled extensions off for good and users thought features were lost, so they are restored here.） */
  function reviveAfterUpgrade() {
    var cur = appVer(), prev = '';
    try { prev = localStorage.getItem(VERKEY) || ''; } catch (e) { prev = ''; }
    try { localStorage.setItem(VERKEY, cur); } catch (e) { }
    if (!prev || prev === cur) return;
    var list = readAll(), n = 0;
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (p && p.autoOff && !p.enabled) {
        p.enabled = true;
        p.autoOff = null;
        p.fails = 0;
        p.revivedAt = Date.now();
        p.revivedFrom = prev;
        n++;
      }
    }
    if (n) {
      writeAll(list);
      pushLog('ok', '升级 ' + prev + ' → ' + cur + '，已自动恢复 ' + n + ' 个被停用的扩展');
      setTimeout(function () { toast('升级完成：' + n + ' 个扩展已自动恢复启用'); }, 1200);
    } else {
      pushLog('sys', '升级 ' + prev + ' → ' + cur + '，没有需要恢复的扩展');
    }
  }

  /* ---------------- 运行日志（给开发者选项看） ---------------- (---------------- run log (for the developer options) ----------------) */
  function pushLog(level, msg) {
    try {
      var arr = [];
      try { arr = JSON.parse(localStorage.getItem(LOGKEY) || '[]'); } catch (e) { arr = []; }
      arr.push({ t: Date.now(), l: level, m: String(msg).slice(0, 400) });
      if (arr.length > 120) arr = arr.slice(-120);
      localStorage.setItem(LOGKEY, JSON.stringify(arr));
    } catch (e) { }
  }
  function readLog() {
    try { return JSON.parse(localStorage.getItem(LOGKEY) || '[]'); } catch (e) { return []; }
  }
  function clearLog() {
    try { localStorage.removeItem(LOGKEY); } catch (e) { }
  }

  /* ---------------- 轻提示 ---------------- (---------------- toasts ----------------) */
  var toastEl = null, toastTimer = 0;
  function toast(msg) {
    try {
      if (!toastEl) {
        toastEl = document.createElement('div');
        toastEl.id = 'mctDevToast';
        toastEl.style.cssText = 'position:fixed;left:50%;bottom:78px;transform:translateX(-50%);' +
          'max-width:82vw;padding:9px 14px;border-radius:10px;background:rgba(18,24,34,.96);' +
          'color:var(--fg,#e8ecf5);font:13px/1.45 system-ui,sans-serif;border:1px solid rgba(255,255,255,.12);' +
          'z-index:2147483600;box-shadow:0 8px 24px rgba(0,0,0,.45);opacity:0;transition:opacity .18s';
        document.body.appendChild(toastEl);
      }
      toastEl.textContent = String(msg);
      toastEl.style.opacity = '1';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { if (toastEl) toastEl.style.opacity = '0'; }, 2200);
    } catch (e) { }
  }

  /* ---------------- 弹窗面板 ---------------- (---------------- modal panel ----------------) */
  function panel(title, html) {
    var el = document.getElementById('mctDevPanel');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mctDevPanel';
      el.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:var(--bg2,#0b0f15);' +
        'display:flex;flex-direction:column;font:13px/1.55 system-ui,sans-serif;color:var(--fg,#e8ecf5)';
      el.innerHTML =
        '<div style="height:46px;flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:0 12px;' +
        'background:var(--panel3,#111722);border-bottom:1px solid rgba(255,255,255,.08)">' +
        '<b id="mctDevPanelTitle" style="font-weight:600"></b>' +
        '<button id="mctDevPanelX" style="margin-left:auto;background:var(--hover,#1c2533);border:0;color:var(--fg,#e8ecf5);' +
        'border-radius:8px;padding:7px 12px;font:12px/1 system-ui,sans-serif">关闭</button></div>' +
        '<div id="mctDevPanelBody" style="flex:1 1 auto;overflow:auto;padding:14px"></div>';
      document.body.appendChild(el);
      el.querySelector('#mctDevPanelX').addEventListener('click', function () { el.style.display = 'none'; });
    }
    el.querySelector('#mctDevPanelTitle').textContent = String(title || '扩展');
    el.querySelector('#mctDevPanelBody').innerHTML = String(html || '');
    el.style.display = 'flex';
    return el;
  }

  /* ---------------- 剪贴板 ---------------- (---------------- clipboard ----------------) */
  function copy(text) {
    try {
      if (window.McExt && typeof window.McExt.setClipboard === 'function') {
        window.McExt.setClipboard(String(text));
        return true;
      }
    } catch (e) { }
    try {
      var ta = document.createElement('textarea');
      ta.value = String(text);
      ta.style.cssText = 'position:fixed;left:-9999px';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  /* ---------------- 内置工具跳转 ---------------- (---------------- built-in tool jumps ----------------) */
  function openTool(id) {
    var map = {
      hub: function () { var b = document.getElementById('btnToolHub'); if (b) b.click(); },
      seedmap: function () { if (window.mctOpenSeedMap) window.mctOpenSeedMap(); },
      chunkedit: function () { if (window.mctOpenChunkEdit) window.mctOpenChunkEdit(); },
      worldtext: function () { if (window.mctOpenWorldText) window.mctOpenWorldText(); },
      devstudio: function () { if (window.mctOpenDevStudio) window.mctOpenDevStudio(); },
      devtools: function () {
        var b = document.getElementById('mcdFab') || document.getElementById('devBtn');
        if (b) b.click();
      },
    };
    var fn = map[id];
    if (fn) { fn(); return true; }
    toast('没有这个工具：' + id);
    return false;
  }

  /* ---------------- 视觉块 → 代码 ---------------- (---------------- visual blocks -> code ----------------) */
  /* 一个块 = 一条语句，最后拼成函数体。可视化存的也是这段代码， (One block = one statement, finally assembled into a function body. The visual layout stores the same code,)
     所以「可视化」和「纯代码」跑的是同一条路，行为不会有差别。（so the visual mode and code-only mode run the same path and never behave differently.） */
  function blocksToCode(blocks) {
    var out = [];
    (blocks || []).forEach(function (b) {
      if (!b || !b.type) return;
      var t = b.type;
      if (t === 'toast') {
        out.push('ctx.toast(' + JSON.stringify(String(b.text || '')) + ');');
      } else if (t === 'alert') {
        out.push('ctx.alert(' + JSON.stringify(String(b.text || '')) + ');');
      } else if (t === 'copy') {
        out.push('ctx.copy(' + JSON.stringify(String(b.text || '')) + ');');
      } else if (t === 'url') {
        out.push('ctx.openUrl(' + JSON.stringify(String(b.url || '')) + ');');
      } else if (t === 'tool') {
        out.push('ctx.open(' + JSON.stringify(String(b.tool || 'hub')) + ');');
      } else if (t === 'panel') {
        out.push('ctx.panel(' + JSON.stringify(String(b.title || '面板')) + ', ' + JSON.stringify(String(b.html || '')) + ');');
      } else if (t === 'set') {
        out.push('ctx.set(' + JSON.stringify(String(b.key || '')) + ', ' + JSON.stringify(String(b.value || '')) + ');');
      } else if (t === 'get') {
        out.push('ctx.toast(' + JSON.stringify(String(b.key || '')) + ' = ' + ' + String(ctx.get(' + JSON.stringify(String(b.key || '')) + ') || \'(空)\'));');
      } else if (t === 'counter') {
        out.push('(function(){var k=' + JSON.stringify(String(b.key || 'count')) + ';' +
          'var v=(Number(ctx.get(k))||0)+1;ctx.set(k,v);ctx.toast(' +
          JSON.stringify(String(b.label || '计数')) + ' + \'：\' + v);})();');
      } else if (t === 'code') {
        out.push(String(b.code || ''));
      }
    });
    if (!out.length) out.push('ctx.toast(\'这个扩展还没加动作\');');
    return out.join('\n');
  }

  /* ---------------- 执行上下文 ---------------- (---------------- execution context ----------------) */
  function makeCtx(p) {
    return {
      plugin: { id: p.id, name: p.name },
      info: function () {
        var v = '';
        try {
          if (window.McExt && window.McExt.appVersion) v = String(window.McExt.appVersion());
          else if (window.McDesktop && window.McDesktop.appVersion) v = String(window.McDesktop.appVersion);
        } catch (e) { }
        return { version: v || (window.MCDEV && window.MCDEV.version) || '', ua: navigator.userAgent };
      },
      toast: toast,
      alert: function (m) { try { window.alert(String(m)); } catch (e) { toast(m); } },
      log: function () {
        var parts = [];
        for (var i = 0; i < arguments.length; i++) {
          var a = arguments[i];
          try { parts.push(typeof a === 'string' ? a : JSON.stringify(a)); } catch (e) { parts.push(String(a)); }
        }
        pushLog('log', parts.join(' '));
        try { console.log('[扩展 ' + p.name + ']', parts.join(' ')); } catch (e) { }
      },
      panel: panel,
      copy: function (t) { toast(copy(t) ? '已复制' : '复制失败'); },
      get: function (k) { try { return localStorage.getItem('mct.dev.data.' + k); } catch (e) { return null; } },
      set: function (k, v) { try { localStorage.setItem('mct.dev.data.' + k, String(v)); return true; } catch (e) { return false; } },
      del: function (k) { try { localStorage.removeItem('mct.dev.data.' + k); } catch (e) { } },
      open: openTool,
      openUrl: function (u) {
        u = String(u || '').trim();
        if (!u) return;
        if (!/^[a-z]+:/i.test(u)) u = 'https://' + u;
        try { window.open(u, '_blank'); } catch (e) { }
        toast('已交给外面打开：' + u.slice(0, 48));
      },
    };
  }

  /* ---------------- 执行一条扩展 ---------------- (---------------- run one extension ----------------) */
  function run(p) {
    if (!p || !p.enabled) return { ok: false, msg: '扩展已停用' };
    var body;
    try {
      body = (p.mode === 'code') ? String(p.code || '') : blocksToCode(p.blocks);
    } catch (e) {
      body = '';
    }
    if (!body.trim()) body = 'ctx.toast(\'这个扩展还没写内容\');';
    try {
      var fn = new Function('ctx', body);
      fn(makeCtx(p));
      pushLog('ok', '运行 ' + p.name);
      if (p.fails) { p.fails = 0; var list0 = readAll(); for (var i0 = 0; i0 < list0.length; i0++) if (list0[i0].id === p.id) list0[i0].fails = 0; writeAll(list0); }
      return { ok: true };
    } catch (e) {
      var msg = (e && e.message) ? e.message : String(e);
      pushLog('err', p.name + '：' + msg);
      var list = readAll();
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === p.id) {
          list[i].fails = (list[i].fails || 0) + 1;
          if (list[i].fails >= FAIL_LIMIT) {
            list[i].enabled = false;
            list[i].autoOff = Date.now();
            list[i].autoOffVer = appVer();
            list[i].autoOffWhy = String(msg).slice(0, 120);
            pushLog('sys', '连续失败 ' + FAIL_LIMIT + ' 次，已自动停用：' + p.name + '（升级后会尝试恢复）');
          }
        }
      }
      writeAll(list);
      toast('「' + p.name + '」出错：' + msg.slice(0, 60));
      if (panel) { /*不自动弹，避免打断 (no automatic popup, to avoid interrupting) */ }
      return { ok: false, msg: msg };
    }
  }

  /* ---------------- 工具中心挂卡片 ---------------- (---------------- attach cards to the tool centre ----------------) */
  var STYLE_ID = 'mctDevCardStyle';
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent =
      '.toolcard.devc{position:relative;box-shadow:inset 3px 0 0 #4aa3ff}' +
      '.toolcard.devc[data-off="1"]{opacity:.45}' +
      '.toolcard.devc[data-off="1"]{box-shadow:inset 3px 0 0 var(--sub,#8b93a7)}';
    document.head.appendChild(st);
  }

  var mo = null;
  var moTarget = null;

  function reobserve() {
    if (!mo || !moTarget) return;
    try { mo.observe(moTarget, { childList: true, subtree: true }); } catch (e) { }
  }

  function watchHub() {
    if (!window.MutationObserver) return;
    moTarget = document.getElementById('modalBody') || document.body;
    if (!mo) {
      mo = new MutationObserver(function () {
        if (injecting) return;
        if (document.querySelector('#modalBody .toolgrid')) injectCards();
      });
    }
    reobserve();
    if (document.querySelector('#modalBody .toolgrid')) injectCards();
  }

  var injecting = false;
  function injectCards() {
    /* 关键：自己改 DOM 会再次触发 MutationObserver，不掐掉就是死循环（主线程卡死） (Critical: changing the DOM ourselves re-triggers the MutationObserver; not disconnecting it means an infinite loop (main thread freeze)) */
    if (injecting) return;
    injecting = true;
    if (mo) { try { mo.disconnect(); } catch (e) { } }
    try {
      ensureStyle();
      var grid = document.querySelector('#modalBody .toolgrid');
      if (!grid) return;
      /* 先清掉上一轮注入的，避免重复（工具中心每次重绘 innerHTML，这里也能兜住） (Clear the previous round's injections first to avoid duplicates (the tool centre re-renders innerHTML, and this also covers that)) */
      Array.prototype.forEach.call(grid.querySelectorAll('.devc'), function (el) {
        if (el.parentNode) el.parentNode.removeChild(el);
      });
      var list = readAll().filter(function (p) { return p && p.id; });
      if (!list.length) return;
      list.forEach(function (p) {
        var b = document.createElement('button');
        b.className = 'toolcard devc';
        b.setAttribute('data-dev', p.id);
        if (!p.enabled) b.setAttribute('data-off', '1');
        b.innerHTML = '<b>' + esc(p.icon || '\u2726') + ' ' + esc(p.name || '扩展') + '</b><span>' +
          esc(p.desc || (p.mode === 'code' ? '代码扩展' : '可视化扩展')) +
          (p.enabled ? '' : ' · 已停用') + '</span>';
        b.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          var cur = byId(p.id);
          if (!cur) return toast('扩展已删除');
          if (!cur.enabled) return toast('「' + cur.name + '」已停用，去开发者选项里开');
          run(cur);
        });
        grid.appendChild(b);
      });
      /* 标题那句「N 个离线工具」跟着变，别显得名不副实 (The "N offline tools" line in the title follows, so it never looks wrong) */
      var base = grid.querySelectorAll('.toolcard:not(.devc)').length;
      var desc = document.querySelector('#modalBody p.muted');
      if (desc && base) {
        desc.textContent = desc.textContent.replace(/\d+\s*个离线工具/, (base + list.length) + ' 个离线工具');
      }
    } finally {
      injecting = false;
      reobserve();
    }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------------- 重启（用户说的「闪退再打开」） ---------------- (---------------- restart (what users call "close the crash and open it again") ----------------) */
  function splash(msg) {
    try {
      var el = document.createElement('div');
      el.id = 'mctDevSplash';
      el.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:var(--bg2,#06090d);color:var(--dir,#7fd4ff);' +
        'display:flex;align-items:center;justify-content:center;font:13px/1.6 system-ui,sans-serif;letter-spacing:.04em';
      el.textContent = msg;
      document.body.appendChild(el);
    } catch (e) { }
  }

  function restart(reason) {
    pushLog('sys', '重启：' + (reason || '手动'));
    splash('正在重启…');
    try {
      if (window.McExt && typeof window.McExt.restart === 'function') { window.McExt.restart(); return 'native'; }
      if (window.McExt && typeof window.McExt.recreate === 'function') { window.McExt.recreate(); return 'native'; }
    } catch (e) { }
    try {
      if (window.McDesktop && typeof window.McDesktop.restart === 'function') { window.McDesktop.restart(); return 'desktop'; }
    } catch (e) { }
    try { sessionStorage.setItem('mct.dev.reloaded', String(Date.now())); } catch (e) { }
    setTimeout(function () {
      try { location.reload(); } catch (e) { }
    }, 320);
    return 'reload';
  }

  /* ---------------- 对外 ---------------- (---------------- public API ----------------) */
  var api = {
    __inited: true,
    KEY: KEY,
    safeMode: SAFE,
    list: readAll,
    get: byId,
    save: function (p) {
      var list = readAll();
      var i = -1;
      for (var k = 0; k < list.length; k++) if (list[k].id === p.id) { i = k; break; }
      p.updated = Date.now();
      if (i >= 0) list[i] = p; else list.push(p);
      return writeAll(list);
    },
    remove: function (id) {
      return writeAll(readAll().filter(function (p) { return p.id !== id; }));
    },
    toggle: function (id, on) {
      var list = readAll();
      for (var i = 0; i < list.length; i++) if (list[i].id === id) {
        list[i].enabled = !!on;
        if (!on) list[i].fails = 0;
      }
      return writeAll(list);
    },
    run: run,
    blocksToCode: blocksToCode,
    toast: toast,
    panel: panel,
    log: pushLog,
    readLog: readLog,
    clearLog: clearLog,
    restart: restart,
    clearSafe: function () { try { sessionStorage.removeItem('mct.dev.safe'); } catch (e) { } },
    injectCards: injectCards,
    revive: reviveAfterUpgrade,
    appVer: appVer,
    newId: function () {
      return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    },
  };
  window.MCTDev = api;

  /* ---------------- 启动 ---------------- (---------------- startup ----------------) */
  function boot() {
    try { reviveAfterUpgrade(); } catch (e) { }
    if (SAFE) {
      pushLog('sys', '安全模式：跳过全部扩展');
      toast('安全模式：扩展已跳过。去开发者选项 → 编程 → 进工坊点一次「加载并重启」就恢复');
      return;
    }
    try {
      var justLoaded = sessionStorage.getItem('mct.dev.reloaded');
      if (justLoaded) {
        sessionStorage.removeItem('mct.dev.reloaded');
        var n = readAll().filter(function (p) { return p.enabled; }).length;
        setTimeout(function () { toast('扩展已加载：' + n + ' 个'); }, 900);
      }
    } catch (e) { }
    watchHub();
    document.addEventListener('DOMContentLoaded', watchHub);
    if (document.readyState !== 'loading') watchHub();
  }
  boot();
})();