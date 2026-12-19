/* ===================================================================
 * prefs.js —— 功能开关的“防丢”备份（* prefs.js -- the "do not lose it" backup for feature switches）
 * -------------------------------------------------------------------
 * 要解决的问题：升级版本后，用户自己打开的开关（自动换行、主题、语言、（* The problem it solves: after upgrading, switches the user had turned on (word wrap, theme, language,）
 * 扩展启用状态、脚本工坊里的作品……）有时会变回默认，得重新设一遍。（* enabled extensions, Script Studio projects ...) sometimes revert to defaults and have to be set again.）
 * 根因是这些状态只存在 WebView 的 localStorage 里，一旦这个存储被系统（* The root cause is that this state lives only in the WebView's localStorage, and once that store is wiped）
 * 或安装过程清掉，就全没了。（* by the system or by the install process, everything is gone.）
 *
 * 做法：localStorage 之外再存一份到“应用自己的文件”里 ——（* The approach: keep another copy outside localStorage, in the app's own files --）
 *   安卓：AndroidBridge.writeAppFile → 应用私有目录 /mct-prefs.json（* Android: AndroidBridge.writeAppFile -> the app-private directory /mct-prefs.json）
 *   桌面：Electron 用户数据目录 /mct-prefs.json（* Desktop: the Electron user data directory /mct-prefs.json）
 *   网页：没有文件系统，退回 IndexedDB（同一个浏览器里跨会话够用）（* Web: no filesystem, so fall back to IndexedDB (good enough across sessions in the same browser)）
 *
 * 启动顺序很关键：本文件必须在其它读开关的脚本之前执行，（* Load order matters: this file must run before any other script that reads switches,）
 * 缺哪个补哪个（只补缺，不覆盖用户当前值），补完其它模块自然读到正确值。（* filling in only what is missing (never overwriting current values), after which the other modules read the right values.）
 * =================================================================== */
(function () {
  'use strict';
  if (window.MCTPrefs && window.MCTPrefs.__inited) return;

  var FILE = 'mct-prefs.json';
  var ONLY_ONCE = 'mct.prefs.restored';

  /* 哪些 key 要保护：这些都是“用户手动开过、丢了会难受”的状态 (Which keys are protected: state the user has turned on by hand and would miss if lost) */
  var PREFIX = ['mct.', 'mctoolbox.', 'mcbe', 'mcbeTheme', 'mct3d.', 'mctAcc', 'mctMkt', 'mctUl'];
  var EXTRA = [
    'mct.autowrap', 'mct3d.backend',
    'mcbeLang', 'mcbeTheme', 'mcbeAccent', 'mcbeImmersive', 'mcbeBig', 'mcbe_name_fix', 'mcbeRecent',
    'mctAccV1', 'mctMktRateV1', 'mctMktDlV1', 'mctMktSrcV1',
    'mctoolbox.studio.graph.v2', 'mctoolbox.studio.code.v2', 'mctoolbox.studio.lang',
    'mctUlSkipVer', 'mctUlSeenDay',
    'mct.dev.plugins.v1', 'mct.dev.ver', 'mct.dev.log.v1',
  ];

  function guarded(k) {
    if (!k) return false;
    for (var i = 0; i < EXTRA.length; i++) if (EXTRA[i] === k) return true;
    for (var j = 0; j < PREFIX.length; j++) if (k.indexOf(PREFIX[j]) === 0) return true;
    return false;
  }

  /* ---------- 收集当前受保护状态 ---------- (---------- collect the currently protected state ----------) */
  function snapshot() {
    var out = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!guarded(k)) continue;
        var v = localStorage.getItem(k);
        if (v != null) out[k] = v;
      }
    } catch (e) { }
    return out;
  }

  /* ---------- Base64 <-> UTF-8 文本（安卓桥用 base64） ---------- (---------- Base64 <-> UTF-8 text (the Android bridge uses base64) ----------) */
  function b64ToText(b64) {
    try {
      var bin = atob(String(b64).replace(/\s+/g, ''));
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      if (window.TextDecoder) return new TextDecoder('utf-8').decode(bytes);
      var s = '';
      for (var j = 0; j < bytes.length; j++) s += String.fromCharCode(bytes[j]);
      try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
    } catch (e) { return ''; }
  }
  function textToB64(text) {
    var bytes = [];
    if (window.TextEncoder) bytes = Array.prototype.slice.call(new TextEncoder().encode(text));
    else {
      var esc = unescape(encodeURIComponent(text));
      for (var i = 0; i < esc.length; i++) bytes.push(esc.charCodeAt(i));
    }
    var bin = '';
    for (var k = 0; k < bytes.length; k++) bin += String.fromCharCode(bytes[k]);
    return btoa(bin);
  }

  /* ---------- 后端：读 / 写 ---------- (---------- backends: read / write ----------) */
  function backend() {
    if (window.AndroidBridge && typeof window.AndroidBridge.writeAppFile === 'function') return 'android';
    if (window.McDesktop && typeof window.McDesktop.prefsSave === 'function') return 'desktop';
    return 'web';
  }

  function readRaw() {
    try {
      var be = backend();
      if (be === 'android') {
        var b64 = window.AndroidBridge.readAppFile(FILE);
        if (b64 && String(b64).indexOf('ERR:') !== 0) return b64ToText(b64);
        return '';
      }
      if (be === 'desktop') return String(window.McDesktop.prefsLoad() || '');
    } catch (e) { }
    return '';
  }

  function writeRaw(text) {
    try {
      var be = backend();
      if (be === 'android') {
        return String(window.AndroidBridge.writeAppFile(FILE, textToB64(text))) === 'OK';
      }
      if (be === 'desktop') return !!window.McDesktop.prefsSave(text);
    } catch (e) { }
    return false;
  }

  /* 网页版：IndexedDB 兜底（同一浏览器里能跨会话，换浏览器就没了，聊胜于无） (Web build: IndexedDB fallback (works across sessions in one browser, gone when the browser changes; better than nothing)) */
  var idb = null;
  function idbOpen(cb) {
    if (!window.indexedDB) { cb(null); return; }
    if (idb) { cb(idb); return; }
    try {
      var req = indexedDB.open('mct-prefs', 1);
      req.onupgradeneeded = function () {
        try { req.result.createObjectStore('kv'); } catch (e) { }
      };
      req.onsuccess = function () { idb = req.result; cb(idb); };
      req.onerror = function () { cb(null); };
    } catch (e) { cb(null); }
  }
  function idbGet(cb) {
    idbOpen(function (db) {
      if (!db) { cb(''); return; }
      try {
        var tx = db.transaction('kv', 'readonly');
        var r = tx.objectStore('kv').get('snap');
        r.onsuccess = function () { cb(typeof r.result === 'string' ? r.result : ''); };
        r.onerror = function () { cb(''); };
      } catch (e) { cb(''); }
    });
  }
  function idbSet(text) {
    idbOpen(function (db) {
      if (!db) return;
      try {
        db.transaction('kv', 'readwrite').objectStore('kv').put(text, 'snap');
      } catch (e) { }
    });
  }

  /* ---------- 恢复：只补缺，不动用户现值 ---------- (---------- restore: fill in only what is missing, never touch current values ----------) */
  var lastRestored = 0;
  function restore(raw) {
    if (!raw) return 0;
    var obj;
    try { obj = JSON.parse(raw); } catch (e) { return 0; }
    if (!obj || typeof obj !== 'object') return 0;
    var n = 0;
    for (var k in obj) {
      if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
      if (!guarded(k)) continue;
      var cur = null;
      try { cur = localStorage.getItem(k); } catch (e) { cur = null; }
      /* 现值存在且不为空就保留用户当前的，绝不回滚 (When a current value exists and is non-empty, keep the user's value and never roll it back) */
      if (cur !== null && cur !== '') continue;
      try { localStorage.setItem(k, obj[k]); n++; } catch (e) { }
    }
    lastRestored = n;
    return n;
  }

  /* ---------- 保存 ---------- (---------- save ----------)
   * 要点：写入是「合并」而不是「覆盖」。（* Important: writes merge rather than overwrite.）
   * 如果某次页面退出时 localStorage 恰好已经是空的（升级、系统清理），（* If localStorage happens to be empty when the page exits (upgrade, system cleanup),）
   * 直接覆盖就会把上一份好备份冲掉，越救越糟。合并能保住旧条目，（* overwriting straight away would wipe the last good backup and make things worse. Merging keeps older entries,）
   * 现值（用户的当前设置）优先。（* and current values (the user's live settings) win.） */
  var lastJson = '';
  function save(force) {
    var snap = snapshot();
    var text = JSON.stringify(snap);
    if (!force && text === lastJson) return false;
    lastJson = text;

    var old = {};
    try { old = JSON.parse(readRaw() || '{}') || {}; } catch (e) { old = {}; }
    var merged = {}, k;
    for (k in old) {
      if (Object.prototype.hasOwnProperty.call(old, k) && guarded(k)) merged[k] = old[k];
    }
    for (k in snap) {
      if (Object.prototype.hasOwnProperty.call(snap, k)) merged[k] = snap[k];
    }
    var out = JSON.stringify(merged);

    var be = backend();
    if (be === 'android' || be === 'desktop') {
      var ok = writeRaw(out);
      if (!ok) idbSet(out);
      return ok;
    }
    idbSet(out);
    return true;
  }

  /* ---------- 启动：先把备份读回来 ---------- (---------- startup: read the backup back first ----------) */
  var restoredNow = 0;
  try {
    var raw0 = readRaw();
    if (raw0) restoredNow = restore(raw0);
  } catch (e) { }
  /* 补回来的东西立刻固化一份，免得下次启动又要重来 (Persist whatever was restored immediately so the next start does not repeat it) */
  if (restoredNow) { try { save(true); } catch (e) { } }

  var be0 = backend();
  if (!raw0 && be0 === 'web') {
    /* 网页版走异步：读到之后补进去；补了东西就提示一次并刷新， (The web build is asynchronous: fill in once loaded; when anything was restored, show one notice and reload,)
       因为其它模块可能已经按默认值初始化过了。（because other modules may already have initialised with defaults.） */
    idbGet(function (t) {
      if (!t) return;
      var n = restore(t);
      if (!n) return;
      try {
        if (sessionStorage.getItem(ONLY_ONCE) === '1') return;
        sessionStorage.setItem(ONLY_ONCE, '1');
      } catch (e) { }
      setTimeout(function () { try { location.reload(); } catch (e2) { } }, 60);
    });
  }

  /* ---------- 之后定期 + 关页前存一次 ---------- (---------- then periodically and once before the page closes ----------) */
  var timer = setInterval(function () { save(false); }, 4000);
  function flush() { try { save(true); } catch (e) { } }
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flush();
  });

  /* ---------- 对外 ---------- (---------- public API ----------) */
  window.MCTPrefs = {
    __inited: true,
    file: FILE,
    backend: backend,
    keys: function () { return Object.keys(snapshot()); },
    snapshot: snapshot,
    restore: function () { return restore(readRaw()); },
    save: function () { return save(true); },
    restored: restoredNow,
    isGuarded: guarded,
    /* * 把当前所有开关强制写一份到文件（开发者面板「备份功能开关」用） (* Force-write every current switch to the file (used by the developer panel's "back up feature switches")) */
    backup: function () { return save(true); },
    /* * 手动从文件恢复一次，返回补回来的条数 (* Restore manually from the file once and return how many entries came back) */
    recover: function () {
      var n = restore(readRaw());
      clearInterval(timer);
      timer = setInterval(function () { save(false); }, 4000);
      return n;
    },
  };

  /* 开发者面板/控制台可见：这次启动补回了多少个开关 (Visible in the developer panel / console: how many switches this start restored) */
  try {
    if (restoredNow) console.info('[prefs] 已从备份补回 ' + restoredNow + ' 项功能开关');
  } catch (e) { }
})();