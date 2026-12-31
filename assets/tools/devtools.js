/* ===================================================================
 * devtools.js —— 开发者选项（主界面 / 区块编辑器共用，22 页）（devtools.js -- developer options, shared by the main UI and the chunk editor, 22 pages）
 *
 * 判定只看版本号，不写死布尔值（the decision reads the version string only; no boolean is hard-coded）：
 *   版本串里出现 beta / alpha / rc / dev / preview / snapshot / canary / 内测 / 测试（a version containing beta / alpha / rc / dev / preview / snapshot / canary)
 *   → 开发模式开；正式版自动关（-> developer mode on; release builds turn it off automatically）。
 * 版本号来源：安卓 window.McExt.appVersion()；桌面 window.McDesktop.appVersion；网页退回 <title> 里的号（version source: window.McExt.appVersion() on Android, window.McDesktop.appVersion on desktop, the web build falls back to the number in <title>）。
 * 强制：?dev=1 / ?dev=0，或 localStorage.mctDev='1' 后刷新（override: ?dev=1 / ?dev=0, or localStorage.mctDev='1' then reload）。
 *
 * 剪贴板：安卓走 McExt.copyText（系统剪贴板），桌面走 McDesktop.copyText（Electron），都不行才退到 navigator.clipboard / execCommand（clipboard: McExt.copyText on Android, McDesktop.copyText on desktop, and navigator.clipboard / execCommand only when neither works）。
 * WebView 的 file:// 页面不是安全上下文，那套 API 会被直接拒，所以不能只靠它（a WebView's file:// page is not a secure context, so that API set is refused and cannot be relied on alone）。
 *
 * 每页按能力自适应（HAS_GL / HAS_BRIDGE），缺能力的页显示「本页不适用」而不是报错（each page adapts to HAS_GL / HAS_BRIDGE and says "not applicable here" instead of erroring）。
 * =================================================================== */
(function () {
  'use strict';
  if (window.MCDEV && window.MCDEV.__inited) return;

  var HAS_GL = !!document.getElementById('glTier');
  var HAS_BRIDGE = !!(window.McExt && typeof window.McExt.glVersion === 'function');

  /* ---------------- 版本判定 ---------------- (---------------- version detection ----------------) */
  function readVersion() {
    try {
      if (window.McExt && typeof window.McExt.appVersion === 'function') {
        var a = String(window.McExt.appVersion() || '');
        if (a) return a;
      }
    } catch (e) {}
    try {
      if (window.McDesktop && window.McDesktop.appVersion) {
        var b = String(window.McDesktop.appVersion);
        if (b) return b;
      }
    } catch (e) {}
    try {
      var m = String(document.title || '').match(/\d+\.\d+\.\d+[0-9a-zA-Z.\-]*/);
      if (m) return m[0];
    } catch (e) {}
    return '';
  }

  var ver = readVersion();
  var titleDev = /内测|测试|beta|dev/i.test(String(document.title || ''));
  var tag = /(beta|alpha|rc\d*|dev|preview|snapshot|canary|内测|测试)/i.test(ver) || titleDev;
  var force = '';
  try {
    var q = new URLSearchParams(location.search);
    force = q.get('dev') || '';
    if (!force) {
      var saved = localStorage.getItem('mctDev');
      if (saved === '1' || saved === '0') force = saved;
    }
  } catch (e) {}
  var on = force === '1' ? true : force === '0' ? false : tag;

  window.MCDEV = {
    __inited: true, on: on, version: ver,
    why: force ? ('手动指定 ' + (force === '1' ? '开' : '关'))
      : (tag ? '版本号带 beta / 内测 之类字样' : '版本号是正式版'),
    log: [], errors: [], net: [], longtasks: [], fps: [], mem: [], clips: [], exports: [], keys: [],
    started: Date.now(),
    fpsPaused: false,
  };

  /* ---------------- 采集（正式版也收，只是不注入 UI） ---------------- (---------------- collection (also in release builds, just not injected into the UI) ----------------) */
  function push(arr, item, cap) {
    arr.push(item);
    if (arr.length > cap) arr.shift();
    if (window.__mcdevRender) window.__mcdevRender();
  }
  function hookConsole() {
    ['log', 'warn', 'error'].forEach(function (k) {
      var old = console[k];
      console[k] = function () {
        try {
          var parts = [];
          for (var i = 0; i < arguments.length; i++) {
            var a = arguments[i];
            parts.push(typeof a === 'string' ? a : (function () {
              try { return JSON.stringify(a); } catch (e) { return String(a); }
            })());
          }
          push(window.MCDEV.log, { t: Date.now(), k: k, m: parts.join(' ').slice(0, 700) }, 300);
        } catch (e) {}
        return old.apply(console, arguments);
      };
    });
  }
  function hookErrors() {
    window.addEventListener('error', function (e) {
      var msg = (e.message || 'error')
        + (e.filename ? ' @ ' + String(e.filename).split('/').pop() + ':' + e.lineno : '');
      push(window.MCDEV.errors, { t: Date.now(), m: msg, s: (e.error && e.error.stack) || '' }, 80);
      push(window.MCDEV.log, { t: Date.now(), k: 'error', m: '未捕获异常：' + msg }, 300);
    });
    window.addEventListener('unhandledrejection', function (e) {
      var r = e.reason;
      var msg = (r && (r.message || r)) || 'promise rejected';
      push(window.MCDEV.errors, { t: Date.now(), m: 'Promise: ' + String(msg).slice(0, 400), s: (r && r.stack) || '' }, 80);
      push(window.MCDEV.log, { t: Date.now(), k: 'error', m: '未处理 Promise：' + String(msg).slice(0, 300) }, 300);
    });
  }
  function hookLongTask() {
    try {
      if (!window.PerformanceObserver) return;
      new PerformanceObserver(function (list) {
        list.getEntries().forEach(function (en) {
          push(window.MCDEV.longtasks, { t: Date.now(), d: Math.round(en.duration), n: en.name }, 120);
        });
      }).observe({ entryTypes: ['longtask'] });
    } catch (e) {}
  }

  /* 网络钩子：顺带支持「慢速 / 断网」模拟，网络页会用 (Network hooks: also support "slow / offline" simulation, used by the network page) */
  var NET = { delay: 0, offline: false };
  function hookNet() {
    try {
      if (window.fetch && !window.fetch.__mcd) {
        var of = window.fetch;
        var nf = function (input, init) {
          var url = typeof input === 'string' ? input : (input && input.url) || '';
          var t0 = performance.now();
          var rec = { t: Date.now(), u: String(url).slice(-140), s: 0, ms: 0, m: (init && init.method) || 'GET' };
          push(window.MCDEV.net, rec, 120);
          if (NET.offline) {
            rec.s = -2; rec.ms = 0;
            return Promise.reject(new TypeError('模拟断网：' + url));
          }
          var run = function () {
            return of.call(window, input, init).then(function (r) {
              rec.s = r.status; rec.ms = Math.round(performance.now() - t0);
              return r;
            }, function (e) {
              rec.s = -1; rec.ms = Math.round(performance.now() - t0);
              throw e;
            });
          };
          if (!NET.delay) return run();
          return new Promise(function (res) { setTimeout(res, NET.delay); }).then(run);
        };
        nf.__mcd = true;
        window.fetch = nf;
      }
      if (window.XMLHttpRequest && !XMLHttpRequest.prototype.__mcd) {
        var open = XMLHttpRequest.prototype.open;
        XMLHttpRequest.prototype.open = function (m, u) {
          var rec = { t: Date.now(), u: String(u).slice(-140), s: 0, ms: 0, m: m || 'GET' };
          push(window.MCDEV.net, rec, 120);
          var t0 = performance.now();
          this.addEventListener('loadend', function () {
            rec.s = this.status; rec.ms = Math.round(performance.now() - t0);
          });
          return open.apply(this, arguments);
        };
        XMLHttpRequest.prototype.__mcd = true;
      }
    } catch (e) {}
  }
  hookConsole(); hookErrors(); hookLongTask(); hookNet();

  /* 帧率 / 内存采样：3D 页每半秒一笔，给「帧率」页画曲线 (Frame rate / memory sampling: one sample every half second on the 3D page, drawn as a curve on the frame-rate page) */
  setInterval(function () {
    try {
      if (window.MCDEV.fpsPaused) return;
      var p = window.__glPerf;
      if (p && p.shown) push(window.MCDEV.fps, { t: Date.now(), v: p.shown, r: p.res || 1 }, 240);
      if (performance.memory) push(window.MCDEV.mem, { t: Date.now(), v: performance.memory.usedJSHeapSize }, 240);
    } catch (e) {}
  }, 500);

  /* 按键记录：任何地方按都能被「按键」页看到 (Key capture: presses anywhere show up on the keys page) */
  try {
    window.addEventListener('keydown', function (e) {
      push(window.MCDEV.keys, {
        t: Date.now(), key: e.key, code: e.code, vk: e.keyCode,
        mod: (e.ctrlKey ? 'Ctrl ' : '') + (e.altKey ? 'Alt ' : '') + (e.shiftKey ? 'Shift ' : '') + (e.metaKey ? 'Meta ' : ''),
      }, 40);
    }, true);
  } catch (e) {}

  /* 被 iframe 嵌进来时不注入（fixed 会被裁），交给主界面那份 (Not injected when framed by an iframe (fixed elements would be clipped); the main UI's copy handles it) */
  var embedded = false;
  try { embedded = new URLSearchParams(location.search).get('embed') === '1'; } catch (e) {}
  if (embedded || !on) return;

  /* ---------------- 小工具 ---------------- (---------------- helpers ----------------) */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function hhmmss(t) {
    var d = new Date(t);
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2)
      + ':' + ('0' + d.getSeconds()).slice(-2);
  }
  function fmtMB(n) {
    if (!n) return '0';
    return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB';
  }

  /* 剪贴板：原生 > Electron > 网页 API > execCommand (Clipboard: native > Electron > web API > execCommand) */
  function clipChannel() {
    try {
      if (window.McExt && typeof window.McExt.copyText === 'function') return 'native';
    } catch (e) {}
    if (window.McDesktop && typeof window.McDesktop.copyText === 'function') return 'desktop';
    if (navigator.clipboard && navigator.clipboard.writeText) return 'api';
    return 'exec';
  }
  function toast(msg) {
    var el = $('mcdToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mcdToast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el.__t);
    el.__t = setTimeout(function () { el.style.opacity = '0'; }, 1600);
  }
  function plainCopy(t) {
    var ta = document.createElement('textarea');
    ta.value = t;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, t.length);
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove();
    return ok;
  }
  function copyText(txt, what) {
    var t = String(txt == null ? '' : txt);
    var note = function (ok, via) {
      push(window.MCDEV.clips, { t: Date.now(), n: t.length, w: what || '', ok: ok, via: via }, 40);
      if (ok) toast('已复制' + (what ? '：' + what : ''));
      else {
        toast('复制被系统拒绝，内容已打到控制台（可长按选字）');
        try { console.log(t); } catch (e) {}
      }
    };
    var ch = clipChannel();
    if (ch === 'native') {
      var a = false;
      try { a = !!window.McExt.copyText(t); } catch (e) {}
      if (a) return note(true, 'native');
    }
    if (ch === 'desktop') {
      var b = false;
      try { b = !!window.McDesktop.copyText(t); } catch (e) {}
      if (b) return note(true, 'desktop');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(function () { note(true, 'api'); }, function () {
        note(plainCopy(t), 'exec');
      });
      return;
    }
    note(plainCopy(t), 'exec');
  }
  function readClip() {
    try {
      if (window.McExt && typeof window.McExt.getClipText === 'function') return String(window.McExt.getClipText() || '');
    } catch (e) {}
    try {
      if (window.McDesktop && typeof window.McDesktop.readClipText === 'function') return String(window.McDesktop.readClipText() || '');
    } catch (e) {}
    return '';
  }
  function download(name, txt) {
    try {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
      a.download = name;
      a.click();
      push(window.MCDEV.exports, { t: Date.now(), n: name, s: String(txt).length }, 30);
      return true;
    } catch (e) { console.log(txt); return false; }
  }

  /* ---------------- 样式 ---------------- (---------------- styles ----------------) */
  var css = ''
    + '#mcdFab{position:fixed;left:10px;bottom:10px;z-index:2147483000;width:46px;height:46px;border-radius:50%;'
    + 'border:1px solid var(--btnbd,#3a4a63);background:var(--bg2,#111a26);color:var(--dir,#7fd4ff);font:700 12px/1 system-ui;letter-spacing:.5px;'
    + 'box-shadow:0 6px 18px rgba(0,0,0,.45);cursor:pointer}'
    + '#mcdFab:hover{background:var(--hover,#16273a)}'
    + '#mcdFab i{position:absolute;top:-4px;right:-4px;min-width:16px;height:16px;border-radius:8px;'
    + 'background:#c0392b;color:#fff;font:700 10px/16px system-ui;font-style:normal;padding:0 4px;display:none}'
    + '#mcdFab.has i{display:block}'
    + '#mcdPanel{position:fixed;left:8px;right:8px;bottom:64px;margin:0 auto;max-width:560px;z-index:2147483001;'
    + 'max-height:min(80vh,760px);display:none;flex-direction:column;background:var(--panel,#0f1720);border:1px solid var(--btnbd,#2c3b4f);'
    + 'border-radius:12px;color:var(--fg,#cfe1f5);font:12px/1.55 ui-monospace,Consolas,monospace;'
    + 'box-shadow:0 16px 44px rgba(0,0,0,.65);overflow:hidden}'
    + '#mcdPanel.on{display:flex}'
    + '.mcd-h{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;padding:8px 10px;'
    + 'border-bottom:1px solid var(--line3,#22303f);background:var(--panel,#0f1720)}'
    + '.mcd-h b{color:var(--dir,#7fd4ff);font-size:12px}'
    + '.mcd-h i{font-style:normal;color:var(--muted2,#7f93a8);font-size:11px}'
    + '.mcd-tabs{flex:0 0 auto;display:flex;gap:4px;padding:6px 8px;overflow-x:auto;border-bottom:1px solid var(--line3,#1b2734);'
    + 'background:var(--panel,#0f1720);scrollbar-width:thin}'
    + '.mcd-tab{flex:0 0 auto;padding:4px 8px;border-radius:6px;background:var(--btn2,#151f2b);color:var(--sub,#8fa6bd);'
    + 'cursor:pointer;border:1px solid transparent;font:inherit;white-space:nowrap}'
    + '.mcd-tab.on{background:var(--active,#1d2c3e);color:var(--dir,#9fd8ff);border-color:var(--btnbd,#2f4a66)}'
    + '.mcd-body{flex:1 1 auto;overflow:auto;padding-bottom:8px}'
    + '.mcd-s{padding:8px 10px;border-bottom:1px solid var(--line3,#1b2734)}'
    + '.mcd-s h4{margin:0 0 6px;color:var(--sub,#8fa6bd);font-weight:600;font-size:11px;letter-spacing:.4px}'
    + '.mcd-r{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:3px 0}'
    + '.mcd-r span{color:var(--sub,#a9bed4);flex:0 0 auto}'
    + '.mcd-r em{font-style:normal;color:var(--bright,#e8f1fb);text-align:right;word-break:break-all;min-width:0}'
    + '.mcd-b{background:var(--btnbg,#1b2a3c);color:var(--fg,#cfe1f5);border:1px solid var(--btnbd,#2f4a66);border-radius:6px;'
    + 'padding:4px 9px;font:inherit;cursor:pointer;white-space:nowrap}'
    + '.mcd-b:hover{background:var(--hover,#23384f)}.mcd-b.warn{border-color:var(--dangerbd,#6b3b3b);color:var(--errtx,#ffb4b4)}'
    + '.mcd-b.on{border-color:#3f7f5a;color:#9ef0bd}'
    + '.mcd-b.sm{padding:2px 7px;font-size:11px}'
    + '.mcd-in{width:110px;background:var(--code,#0b131b);color:var(--fg,#cfe1f5);border:1px solid var(--btnbd,#2f4a66);border-radius:6px;'
    + 'padding:3px 6px;font:inherit}'
    + '.mcd-in.wide{width:100%}'
    + '.mcd-log{max-height:150px;overflow:auto;background:var(--logbg,#0a1119);border:1px solid var(--line3,#1b2734);border-radius:6px;'
    + 'padding:6px;margin-top:6px;white-space:pre-wrap;color:var(--logtx,#93a7bb)}'
    + '.mcd-log b{color:var(--tiptx,#ffd479)}'
    + '.mcd-tip{color:var(--muted2,#7f93a8);font-size:11px;margin-top:4px;display:block}'
    + '.mcd-grid{display:grid;grid-template-columns:1fr 1fr;gap:4px 8px}'
    + '.mcd-kv{background:var(--code,#0c141d);border:1px solid var(--line3,#1b2734);border-radius:6px;padding:5px 7px}'
    + '.mcd-kv u{display:block;text-decoration:none;color:var(--muted2,#7f93a8);font-size:10px}'
    + '.mcd-kv b{color:var(--bright,#dbe8f6);font-weight:600;font-size:12px}'
    + '.mcd-na{padding:18px 12px;color:var(--muted2,#7f93a8);text-align:center}'
    + '.mcd-flag{display:flex;align-items:flex-start;gap:8px;padding:5px 0}'
    + '.mcd-flag input{margin-top:3px}'
    + '.mcd-flag div{flex:1 1 auto;min-width:0}'
    + '.mcd-flag b{display:block;color:var(--bright,#dbe8f6);font-weight:600}'
    + '.mcd-flag u{display:block;text-decoration:none;color:var(--muted2,#7f93a8);font-size:11px}'
    + '.mcd-pass{color:var(--oktx,#7ee2a8)}.mcd-fail{color:var(--errtx,#ff9b9b)}'
    + '#mcdToast{position:fixed;left:50%;transform:translateX(-50%);bottom:120px;z-index:2147483002;'
    + 'background:rgba(12,20,28,.96);color:var(--fg,#cfe1f5);border:1px solid var(--btnbd,#2f4a66);border-radius:8px;'
    + 'padding:7px 12px;font:12px/1.4 ui-monospace,Consolas,monospace;opacity:0;transition:opacity .2s;'
    + 'pointer-events:none;max-width:88%}';

  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  var fab = document.createElement('button');
  fab.id = 'mcdFab'; fab.type = 'button'; fab.title = '开发者选项';
  fab.innerHTML = 'DEV<i>0</i>';
  document.body.appendChild(fab);

  var panel = document.createElement('div');
  panel.id = 'mcdPanel';
  panel.innerHTML =
    '<div class="mcd-h"><b>开发者选项 · 23 页</b><i>' + esc(ver || '未知') + '</i></div>' +
    '<div class="mcd-tabs" id="mcdTabs"></div>' +
    '<div class="mcd-body" id="mcdBody"></div>';
  document.body.appendChild(panel);

  /* ---------------- 页签 ---------------- (---------------- tabs ----------------) */
  var TABS = [
    { id: 'env', name: '概览', build: buildEnv },
    { id: 'device', name: '设备', build: buildDevice },
    { id: 'perf', name: '性能', build: buildPerf },
    { id: 'fps', name: '帧率', build: buildFps },
    { id: 'gfx', name: '渲染', build: buildGfx },
    { id: 'tex', name: '纹理', build: buildTex },
    { id: 'mesh', name: '网格', build: buildMesh },
    { id: 'world', name: '世界', build: buildWorld },
    { id: 'native', name: '原生', build: buildNative },
    { id: 'save', name: '存档', build: buildSave },
    { id: 'net', name: '网络', build: buildNet },
    { id: 'clip', name: '剪贴板', build: buildClip },
    { id: 'file', name: '文件', build: buildFile },
    { id: 'js', name: '控制台', build: buildJs },
    { id: 'key', name: '按键', build: buildKey },
    { id: 'log', name: '日志', build: buildLog },
    { id: 'err', name: '异常', build: buildErr },
    { id: 'store', name: '存储', build: buildStore },
    { id: 'a11y', name: '无障碍', build: buildA11y },
    { id: 'ext', name: '编程', build: buildExt },
    { id: 'lab', name: '实验', build: buildLab },
    { id: 'diag', name: '诊断', build: buildDiag },
    { id: 'about', name: '关于', build: buildAbout },
  ];

  var tabsEl = $('mcdTabs'), bodyEl = $('mcdBody');
  TABS.forEach(function (t, i) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'mcd-tab' + (i === 0 ? ' on' : '');
    b.dataset.tab = t.id;
    b.textContent = t.name;
    b.addEventListener('click', function () { openTab(t.id); });
    tabsEl.appendChild(b);
  });

  var current = 'env';
  var refreshers = {};

  function openTab(id) {
    current = id;
    Array.prototype.forEach.call(tabsEl.children, function (b) {
      b.classList.toggle('on', b.dataset.tab === id);
    });
    var t = TABS.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    bodyEl.innerHTML = t.build();
    if (refreshers[id]) refreshers[id]();
    bodyEl.scrollTop = 0;
  }

  fab.addEventListener('click', function () {
    panel.classList.toggle('on');
    if (panel.classList.contains('on')) openTab(current);
  });

  function na(what) {
    return '<div class="mcd-s"><div class="mcd-na">本页不适用：' + esc(what) + '</div></div>';
  }

  /* ---------------- 1. 概览 ---------------- (---------------- 1. overview ----------------) */
  function buildEnv() {
    var nav = (window.McDesktop && window.McDesktop.platform) || navigator.platform || '—';
    var html = ''
      + '<div class="mcd-s"><h4>版本与判定</h4>'
      + ' <div class="mcd-r"><span>版本</span><em>' + esc(ver || '未知') + '</em></div>'
      + ' <div class="mcd-r"><span>判定</span><em>' + esc(window.MCDEV.why) + '</em></div>'
      + ' <div class="mcd-r"><span>页面</span><em>' + (HAS_GL ? '区块编辑器（3D）' : '主界面') + '</em></div>'
      + ' <div class="mcd-r"><span>桥</span><em>' + (HAS_BRIDGE ? 'McExt 可用' : (window.McDesktop ? 'McDesktop 可用' : '纯网页')) + '</em></div>'
      + ' <div class="mcd-r"><span>剪贴板通道</span><em>' + clipChannel() + '</em></div>'
      + '</div>'
      + '<div class="mcd-s"><h4>运行状态</h4>'
      + ' <div class="mcd-grid">'
      + '  <div class="mcd-kv"><u>已运行</u><b id="mcdUp">—</b></div>'
      + '  <div class="mcd-kv"><u>堆内存</u><b id="mcdHeap">—</b></div>'
      + '  <div class="mcd-kv"><u>异常</u><b id="mcdEnvErr">0</b></div>'
      + '  <div class="mcd-kv"><u>长任务</u><b id="mcdEnvLt">0</b></div>'
      + '</div></div>'
      + '<div class="mcd-s"><h4>快捷</h4>'
      + ' <div class="mcd-r"><span>诊断包（JSON）</span><button class="mcd-b" id="mcdDiag" type="button">导出</button></div>'
      + ' <div class="mcd-r"><span>全部信息</span><button class="mcd-b" id="mcdCopyAll" type="button">复制</button></div>'
      + ' <div class="mcd-r"><span>跳到诊断页</span><button class="mcd-b" id="mcdToDiag" type="button">去</button></div>'
      + '</div>';
    refreshers.env = function () {
      var up = Math.round((Date.now() - window.MCDEV.started) / 1000);
      if ($('mcdUp')) $('mcdUp').textContent = up < 60 ? up + ' 秒' : Math.round(up / 60) + ' 分';
      if ($('mcdHeap')) $('mcdHeap').textContent = performance.memory
        ? fmtMB(performance.memory.usedJSHeapSize) + ' / ' + fmtMB(performance.memory.jsHeapSizeLimit) : '不可用';
      if ($('mcdEnvErr')) $('mcdEnvErr').textContent = window.MCDEV.errors.length;
      if ($('mcdEnvLt')) $('mcdEnvLt').textContent = window.MCDEV.longtasks.length;
      if ($('mcdDiag')) $('mcdDiag').onclick = function () { download('mcbox-diag-' + (ver || 'dev') + '.json', collectDiag()); };
      if ($('mcdCopyAll')) $('mcdCopyAll').onclick = function () { copyText(collectDiag(), '诊断'); };
      if ($('mcdToDiag')) $('mcdToDiag').onclick = function () { openTab('diag'); };
    };
    return html;
  }

  /* ---------------- 2. 设备 ---------------- (---------------- 2. device ----------------) */
  function buildDevice() {
    var ua = navigator.userAgent || '';
    var isWv = /; wv\)/.test(ua);
    var android = (ua.match(/Android\s+([\d.]+)/) || [])[1] || '';
    var model = '';
    try { model = (ua.match(/;\s*([^;)]+)\s+Build\//) || [])[1] || ''; } catch (e) {}
    var html = ''
      + '<div class="mcd-s"><h4>系统</h4>'
      + ' <div class="mcd-grid">'
      + '  <div class="mcd-kv"><u>平台</u><b>' + esc(navigator.platform || '?') + '</b></div>'
      + '  <div class="mcd-kv"><u>WebView</u><b>' + (isWv ? '是（wv）' : '否') + '</b></div>'
      + '  <div class="mcd-kv"><u>安卓</u><b>' + esc(android || '—') + '</b></div>'
      + '  <div class="mcd-kv"><u>机型串</u><b>' + esc(model || '—') + '</b></div>'
      + '  <div class="mcd-kv"><u>核心</u><b>' + (navigator.hardwareConcurrency || '?') + ' 核</b></div>'
      + '  <div class="mcd-kv"><u>内存</u><b>' + (navigator.deviceMemory ? navigator.deviceMemory + ' GB' : '未知') + '</b></div>'
      + '  <div class="mcd-kv"><u>语言</u><b>' + esc(navigator.language || '?') + '</b></div>'
      + '  <div class="mcd-kv"><u>时区</u><b>' + esc(Intl.DateTimeFormat().resolvedOptions().timeZone || '?') + '</b></div>'
      + '</div></div>'
      + '<div class="mcd-s"><h4>屏幕</h4>'
      + ' <div class="mcd-grid">'
      + '  <div class="mcd-kv"><u>物理</u><b>' + screen.width + '×' + screen.height + '</b></div>'
      + '  <div class="mcd-kv"><u>可用</u><b>' + screen.availWidth + '×' + screen.availHeight + '</b></div>'
      + '  <div class="mcd-kv"><u>像素比</u><b>' + (window.devicePixelRatio || 1) + '</b></div>'
      + '  <div class="mcd-kv"><u>视口</u><b id="mcdVp">—</b></div>'
      + '  <div class="mcd-kv"><u>方向</u><b id="mcdOrient">—</b></div>'
      + '  <div class="mcd-kv"><u>色彩深度</u><b>' + (screen.colorDepth || '?') + ' 位</b></div>'
      + '  <div class="mcd-kv"><u>触摸点</u><b>' + (navigator.maxTouchPoints || 0) + '</b></div>'
      + '  <div class="mcd-kv"><u>悬停</u><b>' + (window.matchMedia('(hover:hover)').matches ? '支持' : '不支持') + '</b></div>'
      + '</div></div>'
      + '<div class="mcd-s"><h4>网络 / 电池</h4>'
      + ' <div class="mcd-r"><span>连接类型</span><em id="mcdConn">—</em></div>'
      + ' <div class="mcd-r"><span>下行估算</span><em id="mcdDown">—</em></div>'
      + ' <div class="mcd-r"><span>RTT</span><em id="mcdRtt">—</em></div>'
      + ' <div class="mcd-r"><span>省流量</span><em id="mcdSave">—</em></div>'
      + ' <div class="mcd-r"><span>电池</span><em id="mcdBat">查询中…</em></div>'
      + ' <div class="mcd-r"><span>在线状态</span><em>' + (navigator.onLine ? '在线' : '离线') + '</em></div>'
      + '</div>'
      + '<div class="mcd-s"><h4>UA</h4><div class="mcd-log" style="max-height:110px">' + esc(ua) + '</div>'
      + ' <div class="mcd-r" style="margin-top:4px"><span class="mcd-tip">给排查用的完整串</span>'
      + '  <button class="mcd-b sm" id="mcdUaCopy" type="button">复制</button></div></div>';
    refreshers.device = function () {
      var upd = function () {
        if ($('mcdVp')) $('mcdVp').textContent = innerWidth + '×' + innerHeight;
        if ($('mcdOrient')) $('mcdOrient').textContent = (screen.orientation && screen.orientation.type) || (innerWidth > innerHeight ? '横屏' : '竖屏');
      };
      upd();
      if (!window.__mcdDevResize) {
        window.__mcdDevResize = true;
        window.addEventListener('resize', function () {
          if ($('mcdVp')) $('mcdVp').textContent = innerWidth + '×' + innerHeight;
          if ($('mcdOrient')) $('mcdOrient').textContent = (screen.orientation && screen.orientation.type) || (innerWidth > innerHeight ? '横屏' : '竖屏');
        });
      }
      if ($('mcdUaCopy')) $('mcdUaCopy').onclick = function () { copyText(ua, 'UA'); };
      var c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (c) {
        if ($('mcdConn')) $('mcdConn').textContent = c.effectiveType || c.type || '—';
        if ($('mcdDown')) $('mcdDown').textContent = c.downlink ? c.downlink + ' Mb/s' : '—';
        if ($('mcdRtt')) $('mcdRtt').textContent = c.rtt ? c.rtt + ' ms' : '—';
        if ($('mcdSave')) $('mcdSave').textContent = c.saveData ? '开' : '关';
      }
      try {
        if (navigator.getBattery) {
          navigator.getBattery().then(function (b) {
            var draw = function () {
              if ($('mcdBat')) $('mcdBat').textContent = Math.round(b.level * 100) + '%' + (b.charging ? ' · 充电中' : '');
            };
            draw();
            b.addEventListener('levelchange', draw);
            b.addEventListener('chargingchange', draw);
          }, function () { if ($('mcdBat')) $('mcdBat').textContent = '不可读'; });
        } else if ($('mcdBat')) $('mcdBat').textContent = '不支持';
      } catch (e) {}
    };
    return html;
  }

  /* ---------------- 3. 性能 ---------------- (---------------- 3. performance ----------------) */
  function buildPerf() {
    var p = window.__glPerf || {};
    var html = ''
      + '<div class="mcd-s"><h4>帧率</h4>'
      + ' <div class="mcd-grid">'
      + '  <div class="mcd-kv"><u>当前 fps</u><b id="mcdPfFps">' + (p.shown || '—') + '</b></div>'
      + '  <div class="mcd-kv"><u>平均帧间隔</u><b id="mcdPfMs">' + (p.ema ? p.ema.toFixed(1) + ' ms' : '—') + '</b></div>'
      + '  <div class="mcd-kv"><u>画质比例</u><b id="mcdPfRes">' + (p.res ? Math.round(p.res * 100) + '%' : '—') + '</b></div>'
      + '  <div class="mcd-kv"><u>用户 / 自动</u><b id="mcdPfAd">'
      + (p.resUser != null ? Math.round(p.resUser * 100) : '—') + '% / '
      + (p.resAuto != null ? Math.round(p.resAuto * 100) : '—') + '%</b></div>'
      + '</div>'
      + '<div style="margin-top:6px"><canvas id="mcdSpark" width="480" height="64" '
      + 'style="width:100%;height:64px;background:var(--logbg,#0a1119);border:1px solid var(--line3,#1b2734);border-radius:6px"></canvas>'
      + '<span class="mcd-tip">最近 ' + (window.MCDEV.fps.length || 0) + ' 次采样，纵轴 0–60 帧</span></div>'
      + '</div>'
      + '<div class="mcd-s"><h4>时序</h4><div id="mcdTiming" class="mcd-log">—</div></div>'
      + '<div class="mcd-s"><h4>长任务 Top 5</h4><div id="mcdLtTop" class="mcd-log">—</div></div>'
      + (HAS_GL ? '<div class="mcd-s"><h4>调试 HUD</h4>'
        + '<div class="mcd-r"><span>右下角浮窗</span><button class="mcd-b" id="mcdHud" type="button">开</button></div>'
        + '</div>' : '');
    refreshers.perf = function () {
      drawSpark();
      var nav = performance.getEntriesByType('navigation')[0];
      var paint = performance.getEntriesByType('paint') || [];
      var lines = [];
      if (nav) {
        lines.push('DOMContentLoaded  ' + Math.round(nav.domContentLoadedEventEnd) + ' ms');
        lines.push('load              ' + Math.round(nav.loadEventEnd) + ' ms');
        lines.push('可交互            ' + Math.round(nav.domInteractive) + ' ms');
      }
      paint.forEach(function (x) { lines.push(x.name + '  ' + Math.round(x.startTime) + ' ms'); });
      if (performance.memory) lines.push('堆内存           ' + fmtMB(performance.memory.usedJSHeapSize));
      if ($('mcdTiming')) $('mcdTiming').textContent = lines.join('\n') || '拿不到时序数据';

      var top = window.MCDEV.longtasks.slice().sort(function (a, b) { return b.d - a.d; }).slice(0, 5);
      if ($('mcdLtTop')) {
        $('mcdLtTop').textContent = top.length
          ? top.map(function (x) { return hhmmss(x.t) + '  ' + x.d + ' ms'; }).join('\n')
          : '（没有超过 50ms 的卡顿）';
      }
      if ($('mcdHud')) $('mcdHud').onclick = function () { toggleHud(this); };
    };
    return html;
  }

  function drawSpark() {
    var cv = $('mcdSpark');
    if (!cv || !cv.getContext) return;
    var g = cv.getContext('2d');
    var W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    g.strokeStyle = '#1e2c3a';
    g.lineWidth = 1;
    for (var y = 0; y <= 2; y++) {
      var yy = 6 + y * ((H - 12) / 2);
      g.beginPath(); g.moveTo(0, yy); g.lineTo(W, yy); g.stroke();
    }
    var d = window.MCDEV.fps;
    if (!d.length) return;
    g.strokeStyle = '#5ec8a0';
    g.beginPath();
    d.forEach(function (x, i) {
      var px = (i / Math.max(1, d.length - 1)) * W;
      var py = H - 6 - Math.min(60, x.v) / 60 * (H - 12);
      if (i) g.lineTo(px, py); else g.moveTo(px, py);
    });
    g.stroke();
  }

  var hudOn = false;
  function toggleHud(btn) {
    hudOn = !hudOn;
    if (btn) { btn.textContent = hudOn ? '关' : '开'; btn.classList.toggle('on', hudOn); }
    var box = $('mcdHudBox');
    if (!hudOn) { if (box) box.remove(); return; }
    box = document.createElement('div');
    box.id = 'mcdHudBox';
    box.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:2147482999;background:rgba(8,14,20,.9);'
      + 'color:#8fe1a0;border:1px solid var(--btnbd,#2c3b4f);border-radius:8px;padding:6px 8px;'
      + 'font:11px/1.5 ui-monospace,Consolas,monospace;white-space:pre;pointer-events:none';
    document.body.appendChild(box);
    (function tick() {
      if (!hudOn) return;
      var p = window.__glPerf || {};
      box.textContent = 'fps        ' + (p.shown || '—') + '\n'
        + '窗口帧数   ' + (p.fps || '—') + '\n'
        + '平均帧间隔 ' + (p.ema ? p.ema.toFixed(2) + ' ms' : '—') + '\n'
        + '画质比例   ' + (p.res ? Math.round(p.res * 100) + '%' : '—') + '\n'
        + '用户/自动  ' + (p.resUser != null ? Math.round(p.resUser * 100) : '—') + ' / '
        + (p.resAuto != null ? Math.round(p.resAuto * 100) : '—') + '\n'
        + '像素比     ' + (window.devicePixelRatio || 1);
      requestAnimationFrame(tick);
    })();
  }

  /* ---------------- 4. 帧率 ---------------- (---------------- 4. frame rate ----------------) */
  function buildFps() {
    var d = window.MCDEV.fps;
    var html = ''
      + '<div class="mcd-s"><h4>采样</h4>'
      + ' <div class="mcd-grid">'
      + '  <div class="mcd-kv"><u>样本</u><b id="mcdFpN">' + d.length + '</b></div>'
      + '  <div class="mcd-kv"><u>最低 / 最高</u><b id="mcdFpMinMax">—</b></div>'
      + '  <div class="mcd-kv"><u>平均</u><b id="mcdFpAvg">—</b></div>'
      + '  <div class="mcd-kv"><u>低于 30 帧占比</u><b id="mcdFpBad">—</b></div>'
      + '</div>'
      + ' <div style="margin-top:6px"><canvas id="mcdFpCurve" width="520" height="120" '
      + 'style="width:100%;height:120px;background:var(--logbg,#0a1119);border:1px solid var(--line3,#1b2734);border-radius:6px"></canvas>'
      + '<span class="mcd-tip">纵轴 0–60，每 0.5 秒一笔</span></div>'
      + ' <div class="mcd-r" style="margin-top:6px"><span>暂停采样</span>'
      + '  <button class="mcd-b' + (window.MCDEV.fpsPaused ? ' on' : '') + '" id="mcdFpPause" type="button">'
      + (window.MCDEV.fpsPaused ? '恢复' : '暂停') + '</button></div>'
      + ' <div class="mcd-r"><span>清空样本</span><button class="mcd-b warn" id="mcdFpClear" type="button">清</button></div>'
      + '</div>'
      + '<div class="mcd-s"><h4>分布</h4><div id="mcdFpHist" class="mcd-log" style="max-height:150px">—</div></div>'
      + '<div class="mcd-s"><h4>最近 20 笔</h4><div id="mcdFpTail" class="mcd-log" style="max-height:140px">—</div></div>';
    refreshers.fps = function () {
      drawFps();
      var ds = window.MCDEV.fps;
      if ($('mcdFpN')) $('mcdFpN').textContent = ds.length;
      if (ds.length) {
        var vs = ds.map(function (x) { return x.v; });
        var min = Math.min.apply(null, vs), max = Math.max.apply(null, vs);
        var avg = vs.reduce(function (a, b) { return a + b; }, 0) / vs.length;
        var bad = ds.filter(function (x) { return x.v < 30; }).length;
        if ($('mcdFpMinMax')) $('mcdFpMinMax').textContent = min + ' / ' + max;
        if ($('mcdFpAvg')) $('mcdFpAvg').textContent = avg.toFixed(1) + ' 帧';
        if ($('mcdFpBad')) $('mcdFpBad').textContent = Math.round(bad / ds.length * 100) + '%';
      }
      var bins = [0, 0, 0, 0, 0, 0];
      ds.forEach(function (x) { bins[Math.min(5, Math.floor(x.v / 10))]++; });
      var mx = Math.max.apply(null, bins) || 1;
      if ($('mcdFpHist')) {
        $('mcdFpHist').textContent = bins.map(function (n, i) {
          var lab = (i * 10) + '–' + (i * 10 + 9);
          var bar = new Array(Math.round(n / mx * 24) + 1).join('█');
          return (lab + ' 帧  ').slice(0, 9) + bar + ' ' + n;
        }).join('\n');
      }
      if ($('mcdFpTail')) {
        $('mcdFpTail').textContent = ds.slice(-20).reverse().map(function (x) {
          return hhmmss(x.t) + '  ' + ('    ' + x.v).slice(-4) + ' 帧 · 画质 ' + Math.round((x.r || 1) * 100) + '%';
        }).join('\n') || '（还没有样本：进 3D 预览并让画面动起来才会有）';
      }
      if ($('mcdFpPause')) $('mcdFpPause').onclick = function () {
        window.MCDEV.fpsPaused = !window.MCDEV.fpsPaused;
        openTab('fps');
      };
      if ($('mcdFpClear')) $('mcdFpClear').onclick = function () { window.MCDEV.fps.length = 0; openTab('fps'); };
    };
    return html;
  }
  function drawFps() {
    var cv = $('mcdFpCurve');
    if (!cv || !cv.getContext) return;
    var g = cv.getContext('2d'), W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    g.strokeStyle = '#1e2c3a';
    [0, 15, 30, 45, 60].forEach(function (v) {
      var y = H - 6 - v / 60 * (H - 12);
      g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
      g.fillStyle = '#3f5266';
      g.font = '10px monospace';
      g.fillText(String(v), 2, Math.max(10, y - 2));
    });
    var d = window.MCDEV.fps;
    if (!d.length) return;
    g.strokeStyle = '#5ec8a0';
    g.beginPath();
    d.forEach(function (x, i) {
      var px = (i / Math.max(1, d.length - 1)) * (W - 14) + 14;
      var py = H - 6 - Math.min(60, x.v) / 60 * (H - 12);
      if (i) g.lineTo(px, py); else g.moveTo(px, py);
    });
    g.stroke();
  }

  /* ---------------- 5. 渲染 ---------------- (---------------- 5. rendering ----------------) */
  var capsCache = null;
  function readCaps() {
    if (capsCache) return capsCache;
    var out = { gl: '无', vendor: '', renderer: '', maxTex: 0, maxView: '', exts: [], glsl: '' };
    try {
      var cv = document.createElement('canvas');
      var gl = cv.getContext('webgl2') || cv.getContext('webgl') || cv.getContext('experimental-webgl');
      if (!gl) { capsCache = out; return out; }
      out.gl = gl.getParameter(gl.VERSION);
      out.vendor = gl.getParameter(gl.VENDOR);
      out.renderer = gl.getParameter(gl.RENDERER);
      out.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      var vp = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
      out.maxView = vp ? vp[0] + '×' + vp[1] : '?';
      out.glsl = gl.getParameter(gl.SHADING_LANGUAGE_VERSION) || '';
      out.exts = (gl.getSupportedExtensions() || []);
      var dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        out.unmaskedVendor = gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL);
        out.unmaskedRenderer = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      }
    } catch (e) { out.err = String(e); }
    capsCache = out;
    return out;
  }

  function buildGfx() {
    var c = readCaps();
    var gpuLine = $('glGpu') ? String($('glGpu').textContent) : '';
    var html = ''
      + '<div class="mcd-s"><h4>3D 后端</h4>'
      + ' <div class="mcd-r"><span>当前设置</span><em id="mcd3dSet">—</em></div>'
      + ' <div class="mcd-r"><span>实际在跑</span><em id="mcd3dAct">—</em></div>'
      + ' <div class="mcd-r" style="flex-wrap:wrap;gap:6px;justify-content:flex-start">'
      + '  <button class="mcd-b" id="mcd3dGL" type="button">' + (window.McExt ? '强制 OpenGL ES 3D 渲染' : '强制 OpenGL 3D 渲染') + '</button>'
      + '  <button class="mcd-b" id="mcd3dVK" type="button">强制 Vulkan 3D 渲染</button>'
      + '  <button class="mcd-b" id="mcd3dAuto" type="button">跟随系统</button>'
      + ' </div>'
      + ' <div class="mcd-r"><span>说明</span><em id="mcd3dTip" style="max-width:62%">—</em></div>'
      + ' <div class="mcd-r" id="mcd3dRsRow" style="display:none"><span>改完要重启</span><button class="mcd-b warn" id="mcd3dRs" type="button">重启应用</button></div>'
      + (window.McExt ? (' <div class="mcd-r"><span>OpenGL ES 驱动探测</span><button class="mcd-b" id="mcd3dGlProbe" type="button">跑一遍</button></div>'
        + ' <div class="mcd-log" id="mcd3dGlOut" style="display:none;max-height:140px"></div>') : '')
      + (window.McExt ? (' <div class="mcd-r"><span>Vulkan 设备探测</span><button class="mcd-b" id="mcd3dVkProbe" type="button">跑一遍</button></div>'
        + ' <div class="mcd-log" id="mcd3dVkOut" style="display:none;max-height:140px"></div>') : '')
      + '</div>'
      + '<div class="mcd-s"><h4>GPU</h4>'
      + ' <div class="mcd-r"><span>渲染器</span><em>' + esc(c.unmaskedRenderer || c.renderer || '—') + '</em></div>'
      + ' <div class="mcd-r"><span>厂商</span><em>' + esc(c.unmaskedVendor || c.vendor || '—') + '</em></div>'
      + ' <div class="mcd-r"><span>WebGL</span><em>' + esc(c.gl) + '</em></div>'
      + ' <div class="mcd-r"><span>GLSL</span><em>' + esc(c.glsl) + '</em></div>'
      + ' <div class="mcd-r"><span>纹理上限</span><em>' + (c.maxTex || '?') + '</em></div>'
      + ' <div class="mcd-r"><span>视口上限</span><em>' + esc(c.maxView) + '</em></div>'
      + ' <span class="mcd-tip">' + esc((gpuLine || '（这一页没有 3D 判档信息）').slice(0, 130)) + '</span>'
      + '</div>'
      + '<div class="mcd-s"><h4>档位与调试</h4>'
      + (HAS_GL ? ''
        + ' <div class="mcd-r"><span>强制画质档</span>'
        + '  <select class="mcd-in" id="mcdTier"><option value="">跟随界面</option><option value="low">低配</option>'
        + '   <option value="mid">标准</option><option value="high">高</option><option value="ultra">暴力</option></select></div>'
        + ' <div class="mcd-r"><span>模拟低端机</span><button class="mcd-b" id="mcdFake" type="button">关</button></div>'
        + ' <div class="mcd-r"><span>显示元素边界</span><button class="mcd-b" id="mcdOutline" type="button">关</button></div>'
        : ' <div class="mcd-na">3D 预览没开，档位与低端机模拟在这一页不可用</div>')
      + ' <div class="mcd-r"><span>探测到的扩展</span><button class="mcd-b" id="mcdExt" type="button">'
      + (c.exts.length || 0) + ' 个</button></div>'
      + '</div>'
      + '<div class="mcd-s" id="mcdExtBox" style="display:none"><h4>扩展列表</h4>'
      + '<div class="mcd-log" style="max-height:180px">' + esc(c.exts.join('\n') || '（无）') + '</div></div>';
    refreshers.gfx = function () {
      bind3dBackend();
      if ($('mcdExt')) $('mcdExt').onclick = function () {
        var b = $('mcdExtBox');
        if (b) b.style.display = b.style.display === 'none' ? '' : 'none';
      };
      if ($('mcdTier')) $('mcdTier').onchange = function () {
        var v = this.value;
        if (!v) return;
        var sel = $('glTier');
        if (sel) { sel.value = (v === 'ultra') ? 'high' : v; sel.dispatchEvent(new Event('change', { bubbles: true })); }
        if (v === 'ultra' && window.__mcdev && window.__mcdev.setRes) window.__mcdev.setRes(1);
        console.log('[dev] 强制档位 ' + v);
      };
      if ($('mcdFake')) $('mcdFake').onclick = function () {
        var b = this, on2 = b.textContent !== '开';
        b.textContent = on2 ? '开' : '关';
        b.classList.toggle('on', on2);
        var proto = window.WebGLRenderingContext && WebGLRenderingContext.prototype;
        if (!proto) return;
        if (on2 && !proto.__realGetParameter) {
          proto.__realGetParameter = proto.getParameter;
          proto.getParameter = function (p) {
            if (p === 0x1F01) return 'Adreno (TM) 308 · 模拟低端';
            if (p === 0x1F00) return 'Qualcomm';
            return proto.__realGetParameter.apply(this, arguments);
          };
          capsCache = null;
          console.log('[dev] 已伪造 GL_RENDERER，重进 3D 预览按低配判档');
        } else if (!on2 && proto.__realGetParameter) {
          proto.getParameter = proto.__realGetParameter;
          delete proto.__realGetParameter;
          capsCache = null;
          console.log('[dev] 已恢复真实 GPU 串');
        }
      };
      if ($('mcdOutline')) $('mcdOutline').onclick = function () {
        var on2 = this.textContent !== '开';
        this.textContent = on2 ? '开' : '关';
        this.classList.toggle('on', on2);
        var cssEl = $('mcdOutlineCss');
        if (!on2) { if (cssEl) cssEl.remove(); return; }
        cssEl = document.createElement('style');
        cssEl.id = 'mcdOutlineCss';
        cssEl.textContent = '*{outline:1px solid rgba(0,255,180,.35) !important}';
        document.head.appendChild(cssEl);
      };
    };
    return html;
  }

  /* ---------------- 3D 后端开关（安卓 = 原生 GLES / Vulkan；桌面 = ANGLE 后端） ---------------- (---------------- 3D backend switch (Android = native GLES / Vulkan; desktop = ANGLE backend) ----------------) */
  var dash3d = null;
  function p3d() { return window.MCT3D || null; }

  function paint3d(d) {
    if (!d) return;
    var setEl = $('mcd3dSet'), actEl = $('mcd3dAct'), tip = $('mcd3dTip');
    var name = { auto: '跟随系统', gles: 'OpenGL ES（原生）', gl: 'OpenGL（原生）', vulkan: 'Vulkan（原生）' };
    if (setEl) setEl.textContent = name[d.stored] || d.stored || '—';
    if (actEl) {
      actEl.textContent = (d.actual || '—') + (d.fps ? (' · ' + d.fps + ' 帧') : '');
      actEl.style.color = /Vulkan/.test(d.actual) ? '#9fd8ff' : (/#/.test(String(d.actual)) ? '#ffb4b4' : '');
    }
    if (tip) {
      var t = [];
      if (d.platform === 'android') {
        t.push('安卓的 WebView 后端改不了，这两个开关让 3D 预览绕过 WebGL 走原生');
        if (d.stored === 'vulkan') {
          t.push(d.vkReady ? ('Vulkan 管线可用' + (d.vkDevice ? '：' + d.vkDevice : '')) : ('Vulkan 管线没接上，会回 OpenGL ES'));
        }
        if (d.glesPath) {
          t.push(d.glesPath === 'so'
            ? 'GLES 画在 libmctbvk.so 里（glrender.c，原生 C）'
            : 'GLES 退回了 dex 里的 Java 版（GlNative）');
        }
        if (d.vulkan) t.push('驱动 Vulkan：' + d.vulkan);
        if (d.err) t.push('上次原生渲染报错：' + d.err);
      } else if (d.platform === 'desktop') {
        t.push('桌面靠启动参数切 ANGLE 后端，改完必须重启');
        t.push('当前 use-angle=' + (d.useAngle || '（默认）'));
        if (d.gpu && d.gpu.vulkan) t.push('Chromium Vulkan 状态：' + d.gpu.vulkan);
      } else {
        t.push('网页端后端由浏览器决定，改不了');
      }
      tip.textContent = t.join('；');
    }
    if ($('mcd3dRsRow')) $('mcd3dRsRow').style.display = (d.platform === 'desktop') ? '' : 'none';
  }

  function bind3dBackend() {
    var A = p3d();
    if (!A) {
      var tip0 = $('mcd3dTip');
      if (tip0) tip0.textContent = '后端模块没加载（js/render-backend.js）';
      return;
    }
    A.describe().then(function (d) {
      dash3d = d;
      paint3d(d);
      if ($('mcd3dGL')) $('mcd3dGL').classList.toggle('on', d.stored === 'gles' || d.stored === 'gl');
      if ($('mcd3dVK')) $('mcd3dVK').classList.toggle('on', d.stored === 'vulkan');
      if ($('mcd3dAuto')) $('mcd3dAuto').classList.toggle('on', !d.stored || d.stored === 'auto');
    }).catch(function (e) {
      var tip = $('mcd3dTip');
      if (tip) tip.textContent = '读后端状态失败：' + e;
    });

    function apply(v, label) {
      A.set(v).then(function (r) {
        toast('已设成「' + label + '」' + (r && r.needRestart ? '，重启后生效' : ''));
        if (r && r.needRestart && $('mcd3dRsRow')) $('mcd3dRsRow').style.display = '';
        bind3dBackend();
        /* 安卓：马上让 3D 那边照新设置走一刀 (Android: make the 3D side apply the new setting immediately) */
        try { window.dispatchEvent(new CustomEvent('mct3d:changed', { detail: { backend: v } })); } catch (e) { }
      }).catch(function (e) { toast('设置失败：' + e); });
    }

    if ($('mcd3dGL')) $('mcd3dGL').onclick = function () { apply(window.McExt ? 'gles' : 'gl', window.McExt ? 'OpenGL ES' : 'OpenGL'); };
    if ($('mcd3dVK')) $('mcd3dVK').onclick = function () { apply('vulkan', 'Vulkan'); };
    if ($('mcd3dAuto')) $('mcd3dAuto').onclick = function () { apply('auto', '跟随系统'); };
    if ($('mcd3dRs')) $('mcd3dRs').onclick = function () { if (A.restart) A.restart(); };
    if ($('mcd3dGlProbe')) $('mcd3dGlProbe').onclick = function () {
      var out = $('mcd3dGlOut');
      var raw = '!这一端没有 glProbe';
      try { raw = (window.McExt && window.McExt.glProbe) ? String(window.McExt.glProbe()) : raw; } catch (e) { raw = '!' + e; }
      var j = {};
      try { j = JSON.parse(raw); } catch (e) { j = { err: raw }; }
      if (out) {
        out.style.display = '';
        out.textContent = j.ok
          ? ('驱动：' + (j.device || '?') + '\n厂商：' + (j.vendor || '?') + '\nGL 版本：' + (j.gl || '?'))
          : ('没探出来：' + (j.stage ? (j.stage + ' 阶段 ') : '') + (j.err || j.why || raw));
      }
      toast(j.ok ? ('OpenGL ES 驱动：' + (j.device || '可用')) : 'GLES 驱动没探出来，看下面那行');
    };
    if ($('mcd3dVkProbe')) $('mcd3dVkProbe').onclick = function () {
      var out = $('mcd3dVkOut');
      if (!out) return;
      out.style.display = '';
      out.textContent = '正在问原生要 Vulkan 设备…';
      setTimeout(function () {
        var txt = '';
        try {
          txt = (typeof window.McExt.vkProbe === 'function')
            ? String(window.McExt.vkProbe())
            : '这一端的 McExt 还没有 vkProbe（旧包？）';
          try {
            var j = JSON.parse(txt);
            if (j && j.ok) txt = '能开 Vulkan 设备：' + j.device + '（API ' + j.api + '）';
            else txt = '开不出来 · ' + (j.stage || '?') + ' 阶段 · ' + (j.err || j.why || '原因不明');
          } catch (e) { }
        } catch (e) { txt = '探测抛异常：' + e; }
        out.textContent = txt;
      }, 30);
    };
  }

  /* ---------------- 6. 纹理 ---------------- (---------------- 6. textures ----------------) */
  function buildTex() {
    var hud = $('glInfo') ? String($('glInfo').textContent) : '';
    var m = hud.match(/贴图\s*(\d+)\s*\/\s*(\d+)/);
    var note = $('glNote') ? String($('glNote').textContent || '') : '';
    var html = ''
      + '<div class="mcd-s"><h4>图集</h4>'
      + ' <div class="mcd-grid">'
      + '  <div class="mcd-kv"><u>命中 / 总数</u><b>' + (m ? m[1] + ' / ' + m[2] : '—') + '</b></div>'
      + '  <div class="mcd-kv"><u>缺料</u><b>' + (m ? (Number(m[2]) - Number(m[1])) + ' 格' : '—') + '</b></div>'
      + '</div>'
      + ' <span class="mcd-tip">' + (HAS_GL ? '图集是程序化画的 16×16 格，每格 16px；缺料会填替代色' : '主界面没有 3D 图集') + '</span>'
      + '</div>'
      + '<div class="mcd-s"><h4>HUD 原文</h4><div class="mcd-log" style="max-height:120px">' + esc(hud || '—') + '</div></div>'
      + (note ? '<div class="mcd-s"><h4>渲染备注</h4><div class="mcd-log" style="max-height:120px">' + esc(note) + '</div></div>' : '')
      + (HAS_GL ? '<div class="mcd-s"><h4>导出</h4>'
        + ' <div class="mcd-r"><span>图集 PNG（每格放大 4 倍）</span>'
        + '  <button class="mcd-b" id="mcdAtlas" type="button">存</button></div>'
        + ' <div class="mcd-r"><span>图集清单 JSON</span><button class="mcd-b" id="mcdAtlasJson" type="button">存</button></div>'
        + '</div>' : '');
    refreshers.tex = function () {
      if ($('mcdAtlas')) $('mcdAtlas').onclick = function () {
        try {
          var P = window.V3 && window.V3.preview;
          if (!P || !P.atlasImage) return toast('这页没有图集导出');
          var c = P.atlasImage(4);
          var a = document.createElement('a');
          a.href = c.toDataURL('image/png');
          a.download = 'mcbox-atlas-' + (ver || 'dev') + '.png';
          a.click();
          push(window.MCDEV.exports, { t: Date.now(), n: a.download, s: 0 }, 30);
          toast('图集已导出');
        } catch (e) { toast('导出失败：' + e.message); }
      };
      if ($('mcdAtlasJson')) $('mcdAtlasJson').onclick = function () {
        var o = { version: ver, hud: hud, when: new Date().toISOString() };
        download('mcbox-atlas-' + (ver || 'dev') + '.json', JSON.stringify(o, null, 2));
      };
    };
    return html;
  }

  /* ---------------- 7. 网格 ---------------- (---------------- 7. meshes ----------------) */
  function buildMesh() {
    var info = {};
    try { info = (window.__mcdev && window.__mcdev.info) ? (window.__mcdev.info() || {}) : {}; } catch (e) {}
    var hud = $('glInfo') ? String($('glInfo').textContent) : '';
    var mf = hud.match(/([\d,]+)\s*个面/);
    var html = ''
      + '<div class="mcd-s"><h4>当前网格</h4>'
      + ' <div class="mcd-grid">'
      + '  <div class="mcd-kv"><u>面数</u><b>' + (info.faces || (mf && mf[1]) || '—') + '</b></div>'
      + '  <div class="mcd-kv"><u>构建耗时</u><b>' + (info.ms != null ? info.ms + ' ms' : '—') + '</b></div>'
      + '</div>'
      + ' <div class="mcd-r"><span>期望面数（对账基准）</span><em>54,316</em></div>'
      + ' <div class="mcd-r"><span>期望顶点</span><em>325,896</em></div>'
      + ' <div class="mcd-r"><span>期望 posHash / metaHash</span><em>620e9d49 / 0ea1a505</em></div>'
      + '</div>'
      + '<div class="mcd-s"><h4>动作</h4>'
      + (HAS_GL ? ''
        + ' <div class="mcd-r"><span>网页 vs jar 对账</span><button class="mcd-b" id="mcdMeshParity" type="button">跑</button></div>'
        + ' <div class="mcd-r"><span>重建网格</span><button class="mcd-b" id="mcdMeshRebuild" type="button">跑</button></div>'
        + ' <div class="mcd-r"><span>逐区块面数</span><button class="mcd-b" id="mcdMeshChunks" type="button">看</button></div>'
        : ' <div class="mcd-na">这一页没有 3D 预览，网格不可重建</div>')
      + ' <div class="mcd-r"><span>导出网格摘要</span><button class="mcd-b" id="mcdMeshExp" type="button">存</button></div>'
      + '</div>'
      + '<div class="mcd-s" id="mcdMeshBox" style="display:none"><h4>逐区块</h4>'
      + '<div class="mcd-log" id="mcdMeshList" style="max-height:200px">—</div></div>';
    refreshers.mesh = function () {
      if ($('mcdMeshParity')) $('mcdMeshParity').onclick = function () {
        if (window.__mcdev && window.__mcdev.parity) { window.__mcdev.parity(); toast('已发起对账，结果看 HUD 与日志'); }
        else toast('这页没有对账入口');
      };
      if ($('mcdMeshRebuild')) $('mcdMeshRebuild').onclick = function () {
        try {
          var P = window.V3 && window.V3.preview;
          if (!P || !P.rebuild) return toast('没有重建入口');
          P.rebuild();
          toast('已重建，新面数看 HUD');
        } catch (e) { toast('重建失败：' + e.message); }
      };
      if ($('mcdMeshChunks')) $('mcdMeshChunks').onclick = function () {
        var box = $('mcdMeshBox'), list = $('mcdMeshList');
        if (!box) return;
        box.style.display = '';
        var lines = [];
        try {
          var P = window.V3 && window.V3.preview;
          var st = P && P.state;
          var per = st && (st.chunkFaces || st.perChunk);
          if (per && typeof per === 'object') {
            Object.keys(per).slice(0, 60).forEach(function (k) { lines.push(k + '  ' + per[k] + ' 面'); });
          }
        } catch (e) {}
        if (!lines.length) {
          var hud2 = $('glInfo') ? String($('glInfo').textContent) : '';
          lines.push(hud2 || '（这一版预览没按区块暴露面数，只给总数）');
        }
        list.textContent = lines.join('\n');
      };
      if ($('mcdMeshExp')) $('mcdMeshExp').onclick = function () {
        download('mcbox-mesh-' + (ver || 'dev') + '.json', JSON.stringify({
          version: ver, info: info, hud: hud, when: new Date().toISOString(),
        }, null, 2));
      };
    };
    return html;
  }

  /* ---------------- 8. 世界 ---------------- (---------------- 8. world ----------------) */
  function buildWorld() {
    var stateTxt = $('state') ? String($('state').textContent) : '';
    var chunkN = $('chunkList') ? $('chunkList').children.length : 0;
    var seed = '—';
    try {
      var P = window.V3 && window.V3.preview;
      if (P && P.state && P.state.seed != null) seed = P.state.seed;
    } catch (e) {}
    var html = ''
      + '<div class="mcd-s"><h4>当前存档</h4>'
      + ' <div class="mcd-r"><span>状态</span><em>' + esc(stateTxt || '（未打开）') + '</em></div>'
      + ' <div class="mcd-r"><span>区块条目</span><em>' + (chunkN || '—') + '</em></div>'
      + ' <div class="mcd-r"><span>种子</span><em>' + esc(seed) + '</em></div>'
      + '</div>'
      + '<div class="mcd-s"><h4>坐标范围</h4>'
      + '<div class="mcd-log" id="mcdWorldRange" style="max-height:120px">' + esc(stateTxt || '—') + '</div>'
      + '</div>'
      + '<div class="mcd-s"><h4>层高 / 亮度</h4>'
      + ' <div class="mcd-r"><span>剖到 Y</span><em>' + esc($('glCut') ? $('glCut').value : '—') + '</em></div>'
      + ' <div class="mcd-r"><span>从 Y</span><em>' + esc($('glFrom') ? $('glFrom').value : '—') + '</em></div>'
      + ' <div class="mcd-r"><span>地下亮度</span><em>' + esc($('glBright') ? $('glBright').value : '—') + '</em></div>'
      + '</div>';
    refreshers.world = function () {};
    return html;
  }

  /* ---------------- 9. 原生 ---------------- (---------------- 9. native ----------------) */
  function buildNative() {
    if (!HAS_BRIDGE) return na('这一页没有原生桥（桌面走 Chromium 的 GPU 进程，安卓才有 EGL/GLES3）');
    var keys = [];
    try {
      for (var k in window.McExt) { if (typeof window.McExt[k] === 'function') keys.push(k); }
    } catch (e) {}
    var html = ''
      + '<div class="mcd-s"><h4>环境</h4>'
      + ' <div class="mcd-r"><span>GL 版本</span><em>' + esc(safeCall('glVersion')) + '</em></div>'
      + ' <div class="mcd-r"><span>桥方法</span><em>' + keys.length + ' 个</em></div>'
      + '</div>'
      + '<div class="mcd-s"><h4>自检</h4>'
      + ' <div class="mcd-r"><span>EGL / 着色器 / 像素（16 项）</span><button class="mcd-b" id="mcdSelf" type="button">跑</button></div>'
      + ' <div class="mcd-r"><span>Vulkan 设备</span><button class="mcd-b" id="mcdVk" type="button">探测</button></div>'
      + ' <pre class="mcd-log" id="mcdNativeOut" style="max-height:220px">点上面的按钮</pre>'
      + '</div>'
      + '<div class="mcd-s"><h4>方法清单</h4>'
      + '<div class="mcd-log" style="max-height:150px">' + esc(keys.join('\n')) + '</div></div>';
    refreshers.native = function () {
      $('mcdSelf').onclick = function () {
        var out = $('mcdNativeOut');
        if (window.__mcdev && window.__mcdev.selfTest) {
          window.__mcdev.selfTest();
          out.textContent = '已触发，结果在编辑器里那块自检面板';
        } else if (window.McExt && window.McExt.glSelfTest) {
          out.textContent = '正在跑…';
          try { out.textContent = prettyJson(window.McExt.glSelfTest()); } catch (e) { out.textContent = String(e); }
        } else out.textContent = '这一页没有自检入口';
      };
      $('mcdVk').onclick = function () {
        var out = $('mcdNativeOut');
        try { out.textContent = prettyJson(window.McExt.glVkProbe()); } catch (e) { out.textContent = String(e); }
      };
    };
    return html;
  }
  function safeCall(name) {
    try { return (window.McExt && window.McExt[name]) ? String(window.McExt[name]()) : '—'; } catch (e) { return '—'; }
  }
  function prettyJson(s) {
    try { return JSON.stringify(JSON.parse(String(s)), null, 2); } catch (e) { return String(s); }
  }

  /* ---------------- 10. 存档 ---------------- (---------------- 10. saves ----------------) */
  function buildSave() {
    var info = $('glInfo') ? String($('glInfo').textContent) : '';
    var stateTxt = $('state') ? String($('state').textContent) : '';
    var chunkN = $('chunkList') ? $('chunkList').children.length : 0;
    var html = ''
      + '<div class="mcd-s"><h4>当前存档</h4>'
      + ' <div class="mcd-r"><span>状态</span><em>' + esc(stateTxt || '（未打开）') + '</em></div>'
      + ' <div class="mcd-r"><span>区块条目</span><em>' + (chunkN || '—') + '</em></div>'
      + ' <div class="mcd-r"><span>HUD</span><em>' + esc(info || '—') + '</em></div>'
      + '</div>'
      + (HAS_GL ? ''
        + '<div class="mcd-s"><h4>网格</h4>'
        + ' <div class="mcd-r"><span>面数</span><em id="mcdWFaces">—</em></div>'
        + ' <div class="mcd-r"><span>对账（网页 vs jar）</span><button class="mcd-b" id="mcdParity" type="button">跑</button></div>'
        + ' <div class="mcd-r"><span>导出网格摘要</span><button class="mcd-b" id="mcdWMesh" type="button">导出</button></div>'
        + '</div>'
        : '<div class="mcd-s"><div class="mcd-na">这一页没有 3D 预览，网格信息不可用</div></div>');
    refreshers.save = function () {
      var m = (info || '').match(/([\d,]+)\s*个面/);
      if ($('mcdWFaces')) $('mcdWFaces').textContent = m ? m[1] : '—';
      if ($('mcdParity')) $('mcdParity').onclick = function () {
        if (window.__mcdev && window.__mcdev.parity) window.__mcdev.parity();
        else console.warn('[dev] 这页没有对账入口');
      };
      if ($('mcdWMesh')) $('mcdWMesh').onclick = function () {
        var o = (window.__mcdev && window.__mcdev.info) ? window.__mcdev.info() : {};
        download('mcbox-mesh-' + (ver || 'dev') + '.json', JSON.stringify({
          version: ver, hud: info, info: o, when: new Date().toISOString(),
        }, null, 2));
      };
    };
    return html;
  }

  /* ---------------- 11. 网络 ---------------- (---------------- 11. network ----------------) */
  function buildNet() {
    var n = window.MCDEV.net;
    var bad = n.filter(function (x) { return x.s < 0 || x.s >= 400; }).length;
    var slow = n.filter(function (x) { return x.ms >= 500; }).length;
    var html = ''
      + '<div class="mcd-s"><h4>统计</h4>'
      + ' <div class="mcd-grid">'
      + '  <div class="mcd-kv"><u>请求</u><b id="mcdNetN">' + n.length + '</b></div>'
      + '  <div class="mcd-kv"><u>失败</u><b>' + bad + '</b></div>'
      + '  <div class="mcd-kv"><u>慢（≥500ms）</u><b>' + slow + '</b></div>'
      + '  <div class="mcd-kv"><u>模拟</u><b id="mcdNetMode">正常</b></div>'
      + '</div></div>'
      + '<div class="mcd-s"><h4>模拟</h4>'
      + ' <div class="mcd-r"><span>慢速（+800ms）</span><button class="mcd-b" id="mcdSlow" type="button">关</button></div>'
      + ' <div class="mcd-r"><span>断网</span><button class="mcd-b warn" id="mcdOff" type="button">关</button></div>'
      + ' <span class="mcd-tip">只影响网页里走 fetch/XHR 的请求，跟系统网络无关</span>'
      + '</div>'
      + '<div class="mcd-s"><h4>请求记录</h4><div class="mcd-log" id="mcdNetBox" style="max-height:260px">—</div>'
      + ' <div class="mcd-r" style="margin-top:4px"><span class="mcd-tip">状态码 / 耗时 / 地址尾部</span>'
      + '  <button class="mcd-b sm" id="mcdNetClear" type="button">清空</button></div></div>';
    refreshers.net = function () {
      renderNet();
      $('mcdSlow').onclick = function () {
        var on2 = this.textContent !== '开';
        this.textContent = on2 ? '开' : '关';
        this.classList.toggle('on', on2);
        NET.delay = on2 ? 800 : 0;
        $('mcdNetMode').textContent = on2 ? '慢速' : (NET.offline ? '断网' : '正常');
      };
      $('mcdOff').onclick = function () {
        var on2 = this.textContent !== '开';
        this.textContent = on2 ? '开' : '关';
        this.classList.toggle('on', on2);
        NET.offline = on2;
        $('mcdNetMode').textContent = NET.offline ? '断网' : (NET.delay ? '慢速' : '正常');
      };
      $('mcdNetClear').onclick = function () { window.MCDEV.net.length = 0; renderNet(); };
    };
    return html;
  }
  function renderNet() {
    var box = $('mcdNetBox');
    if (!box) return;
    var n = window.MCDEV.net.slice(-40).reverse();
    box.innerHTML = n.length ? n.map(function (x) {
      var c = x.s >= 400 || x.s < 0 ? '#ff9b9b' : x.s >= 300 ? '#ffd479' : '#93a7bb';
      return '<b>' + hhmmss(x.t) + '</b> <span style="color:' + c + '">'
        + (x.s === 0 ? '…' : x.s) + ' ' + x.ms + 'ms</span> ' + esc(x.m || '') + ' ' + esc(x.u);
    }).join('\n') : '（还没有请求）';
  }

  /* ---------------- 12. 剪贴板 ---------------- (---------------- 12. clipboard ----------------) */
  function buildClip() {
    var ch = clipChannel();
    var chName = { native: '原生系统剪贴板（推荐）', desktop: 'Electron 剪贴板', api: 'navigator.clipboard', exec: 'execCommand 兜底' }[ch];
    var html = ''
      + '<div class="mcd-s"><h4>通道</h4>'
      + ' <div class="mcd-r"><span>当前走哪条</span><em>' + esc(chName) + '</em></div>'
      + ' <div class="mcd-r"><span>读回能力</span><em>' + (ch === 'native' || ch === 'desktop' ? '可读回' : '只能写') + '</em></div>'
      + ' <span class="mcd-tip">WebView 打开 file:// 页面时不是安全上下文，'
      + 'navigator.clipboard 会直接抛「剪贴板被拒」——所以优先走原生。</span>'
      + '</div>'
      + '<div class="mcd-s"><h4>手写测试</h4>'
      + ' <div class="mcd-r"><span>要写的内容</span>'
      + '  <button class="mcd-b sm" id="mcdClipStamp" type="button">填时间戳</button></div>'
      + ' <input class="mcd-in wide" id="mcdClipIn" value="MC工具箱 剪贴板测试" style="width:100%;margin:4px 0">'
      + ' <div class="mcd-r"><span>写入</span><button class="mcd-b" id="mcdClipWrite" type="button">写</button></div>'
      + ' <div class="mcd-r"><span>读回</span><button class="mcd-b" id="mcdClipRead" type="button">读</button></div>'
      + ' <div class="mcd-log" id="mcdClipOut" style="max-height:110px">—</div>'
      + '</div>'
      + '<div class="mcd-s"><h4>复制历史</h4><div id="mcdClipHist" class="mcd-log" style="max-height:200px">—</div>'
      + ' <div class="mcd-r" style="margin-top:4px"><span class="mcd-tip">每次点「复制」都记一笔，含走的通道</span>'
      + '  <button class="mcd-b sm warn" id="mcdClipClear" type="button">清空</button></div></div>';
    refreshers.clip = function () {
      $('mcdClipStamp').onclick = function () {
        $('mcdClipIn').value = 'MC工具箱 ' + new Date().toLocaleString('zh-CN');
      };
      $('mcdClipWrite').onclick = function () {
        var v = $('mcdClipIn').value;
        copyText(v, '手写测试');
        var back = readClip();
        $('mcdClipOut').textContent = '写入：' + v.length + ' 字\n'
          + '读回：' + (back ? (back === v ? '一致 ✓' : '不一致："' + back.slice(0, 60) + '"') : '读不到（这条通道不支持读，或系统限制）');
      };
      $('mcdClipRead').onclick = function () {
        var back = readClip();
        $('mcdClipOut').textContent = back ? ('剪贴板内容（' + back.length + ' 字）：\n' + back.slice(0, 500)) : '读不到内容';
      };
      $('mcdClipClear').onclick = function () { window.MCDEV.clips.length = 0; openTab('clip'); };
      var c = window.MCDEV.clips.slice(-30).reverse();
      if ($('mcdClipHist')) {
        $('mcdClipHist').textContent = c.length ? c.map(function (x) {
          return hhmmss(x.t) + '  ' + (x.ok ? '✓' : '✗') + '  ' + x.via + '  ' + x.n + ' 字'
            + (x.w ? '  ' + x.w : '');
        }).join('\n') : '（还没复制过）';
      }
    };
    return html;
  }

  /* ---------------- 13. 文件 ---------------- (---------------- 13. files ----------------) */
  function buildFile() {
    var html = ''
      + '<div class="mcd-s"><h4>导出</h4>'
      + ' <div class="mcd-r"><span>完整诊断包</span><button class="mcd-b" id="mcdFDiag" type="button">导出</button></div>'
      + ' <div class="mcd-r"><span>存储快照（全部 localStorage）</span><button class="mcd-b" id="mcdFStore" type="button">导出</button></div>'
      + ' <div class="mcd-r"><span>日志（纯文本）</span><button class="mcd-b" id="mcdFLog" type="button">导出</button></div>'
      + ' <div class="mcd-r"><span>异常清单</span><button class="mcd-b" id="mcdFErr" type="button">导出</button></div>'
      + ' <div class="mcd-r"><span>特性开关</span><button class="mcd-b" id="mcdFFlag" type="button">导出</button></div>'
      + '</div>'
      + '<div class="mcd-s"><h4>导入</h4>'
      + ' <input id="mcdFIn" type="file" accept=".json" hidden>'
      + ' <div class="mcd-r"><span>导入特性开关 JSON</span><button class="mcd-b" id="mcdFImp" type="button">选文件</button></div>'
      + ' <div class="mcd-log" id="mcdFOut" style="max-height:110px">—</div>'
      + '</div>'
      + '<div class="mcd-s"><h4>本次会话导出记录</h4>'
      + '<div id="mcdFHist" class="mcd-log" style="max-height:170px">—</div></div>';
    refreshers.file = function () {
      $('mcdFDiag').onclick = function () { download('mcbox-diag-' + (ver || 'dev') + '.json', collectDiag()); };
      $('mcdFStore').onclick = function () {
        var o = {};
        try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); o[k] = localStorage.getItem(k); } } catch (e) {}
        download('mcbox-storage-' + (ver || 'dev') + '.json', JSON.stringify(o, null, 2));
      };
      $('mcdFLog').onclick = function () {
        var txt = window.MCDEV.log.map(function (x) {
          return hhmmss(x.t) + ' [' + x.k + '] ' + x.m;
        }).join('\n');
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' }));
        a.download = 'mcbox-log-' + (ver || 'dev') + '.txt';
        a.click();
        push(window.MCDEV.exports, { t: Date.now(), n: a.download, s: txt.length }, 30);
      };
      $('mcdFErr').onclick = function () {
        download('mcbox-errors-' + (ver || 'dev') + '.json', JSON.stringify(window.MCDEV.errors, null, 2));
      };
      $('mcdFFlag').onclick = function () {
        download('mcbox-flags-' + (ver || 'dev') + '.json', JSON.stringify(readFlags(), null, 2));
      };
      $('mcdFImp').onclick = function () { $('mcdFIn').click(); };
      $('mcdFIn').onchange = function () {
        var f = this.files && this.files[0];
        if (!f) return;
        var rd = new FileReader();
        rd.onload = function () {
          try {
            var o = JSON.parse(String(rd.result));
            if (!o || typeof o !== 'object') throw new Error('不是对象');
            writeFlags(o);
            $('mcdFOut').textContent = '已导入 ' + Object.keys(o).length + ' 个开关：' + JSON.stringify(o);
            toast('开关已导入');
          } catch (e) {
            $('mcdFOut').textContent = '导入失败：' + e.message;
          }
        };
        rd.readAsText(f);
      };
      var ex = window.MCDEV.exports.slice(-20).reverse();
      if ($('mcdFHist')) {
        $('mcdFHist').textContent = ex.length ? ex.map(function (x) {
          return hhmmss(x.t) + '  ' + x.n + '  ' + (x.s ? x.s + ' B' : '');
        }).join('\n') : '（还没导出过）';
      }
    };
    return html;
  }

  /* ---------------- 14. 控制台 ---------------- (---------------- 14. console ----------------) */
  var jsHist = [];
  function buildJs() {
    var html = ''
      + '<div class="mcd-s"><h4>执行表达式</h4>'
      + ' <input class="mcd-in" id="mcdJsIn" placeholder="例如 __glPerf.shown" style="width:100%">'
      + ' <div class="mcd-r" style="margin-top:4px"><span class="mcd-tip">全局作用域，回车执行</span>'
      + '  <button class="mcd-b" id="mcdJsRun" type="button">执行</button></div>'
      + ' <div class="mcd-log" id="mcdJsOut" style="max-height:220px">—</div>'
      + '</div>'
      + '<div class="mcd-s"><h4>常用对象</h4>'
      + ' <div class="mcd-r"><span>window.MCDEV</span><button class="mcd-b sm" data-js="MCDEV" type="button">看</button></div>'
      + ' <div class="mcd-r"><span>window.__glPerf</span><button class="mcd-b sm" data-js="__glPerf" type="button">看</button></div>'
      + ' <div class="mcd-r"><span>window.__mcdev</span><button class="mcd-b sm" data-js="__mcdev" type="button">看</button></div>'
      + ' <div class="mcd-r"><span>V3.preview.info()</span><button class="mcd-b sm" data-js="V3 && V3.preview && V3.preview.info ? V3.preview.info() : null" type="button">看</button></div>'
      + ' <div class="mcd-r"><span>McExt 方法</span><button class="mcd-b sm" data-js="Object.keys(McExt||{})" type="button">看</button></div>'
      + '</div>'
      + '<div class="mcd-s"><h4>历史</h4><div id="mcdJsHist" class="mcd-log" style="max-height:130px">—</div></div>';
    refreshers.js = function () {
      var run = function () {
        var src = $('mcdJsIn').value;
        if (!src) return;
        var out;
        try {
          var r = (0, eval)(src);
          out = '↙ ' + src + '\n' + fmtVal(r);
        } catch (e) {
          out = '↙ ' + src + '\n✗ ' + (e && e.message ? e.message : String(e));
        }
        $('mcdJsOut').textContent = out;
        jsHist.push(src);
        if (jsHist.length > 20) jsHist.shift();
        $('mcdJsHist').textContent = jsHist.slice().reverse().join('\n');
      };
      $('mcdJsRun').onclick = run;
      $('mcdJsIn').onkeydown = function (e) { if (e.key === 'Enter') run(); };
      Array.prototype.forEach.call(bodyEl.querySelectorAll('button[data-js]'), function (b) {
        b.onclick = function () { $('mcdJsIn').value = b.dataset.js; run(); };
      });
      $('mcdJsHist').textContent = jsHist.slice().reverse().join('\n') || '（还没执行过）';
    };
    return html;
  }
  function fmtVal(r) {
    if (r === undefined) return 'undefined';
    if (r === null) return 'null';
    if (typeof r === 'function') return 'function ' + (r.name || '(匿名)') + '()';
    if (typeof r !== 'object') return String(r);
    try { return JSON.stringify(r, null, 2).slice(0, 2000); } catch (e) { return String(r); }
  }

  /* ---------------- 15. 按键 ---------------- (---------------- 15. keys ----------------) */
  function buildKey() {
    var html = ''
      + '<div class="mcd-s"><h4>按一个键试试</h4>'
      + ' <div class="mcd-grid">'
      + '  <div class="mcd-kv"><u>key</u><b id="mcdKKey">—</b></div>'
      + '  <div class="mcd-kv"><u>code</u><b id="mcdKCode">—</b></div>'
      + '  <div class="mcd-kv"><u>keyCode</u><b id="mcdKVk">—</b></div>'
      + '  <div class="mcd-kv"><u>修饰键</u><b id="mcdKMod">—</b></div>'
      + '</div>'
      + ' <span class="mcd-tip">面板开着就能捕捉，不用点输入框</span>'
      + '</div>'
      + '<div class="mcd-s"><h4>最近按键</h4><div id="mcdKList" class="mcd-log" style="max-height:260px">—</div>'
      + ' <div class="mcd-r" style="margin-top:4px"><span class="mcd-tip">最多 40 条</span>'
      + '  <button class="mcd-b sm warn" id="mcdKClear" type="button">清空</button></div></div>'
      + '<div class="mcd-s"><h4>页面内已绑定的快捷键（人工核对用）</h4>'
      + ' <div class="mcd-log" style="max-height:120px">Ctrl/⌘ + F 搜索存档内查找　·　空格 播放/暂停（若该页有）　·　方向键 旋转（3D 页）</div></div>';
    refreshers.key = function () {
      var paint = function () {
        var last = window.MCDEV.keys[window.MCDEV.keys.length - 1];
        if (last) {
          if ($('mcdKKey')) $('mcdKKey').textContent = last.key;
          if ($('mcdKCode')) $('mcdKCode').textContent = last.code;
          if ($('mcdKVk')) $('mcdKVk').textContent = last.vk;
          if ($('mcdKMod')) $('mcdKMod').textContent = last.mod || '无';
        }
        if ($('mcdKList')) {
          $('mcdKList').textContent = window.MCDEV.keys.slice(-20).reverse().map(function (x) {
            return hhmmss(x.t) + '  ' + (x.mod || '') + x.key + '  (' + x.code + ' / ' + x.vk + ')';
          }).join('\n') || '（还没按键）';
        }
      };
      paint();
      if (!window.__mcdKeyTick) {
        window.__mcdKeyTick = setInterval(paint, 400);
      }
      $('mcdKClear').onclick = function () { window.MCDEV.keys.length = 0; paint(); };
    };
    return html;
  }

  /* ---------------- 16. 日志 ---------------- (---------------- 16. logs ----------------) */
  function buildLog() {
    var html = ''
      + '<div class="mcd-s"><h4>控制台</h4>'
      + ' <div class="mcd-r"><span>过滤</span><input class="mcd-in" id="mcdLogQ" placeholder="关键字"></div>'
      + ' <div class="mcd-log" id="mcdLog" style="max-height:320px">—</div>'
      + ' <div class="mcd-r" style="margin-top:4px"><span class="mcd-tip">log / warn / error</span>'
      + '  <span><button class="mcd-b sm" id="mcdLogCopy" type="button">复制</button>'
      + '  <button class="mcd-b sm warn" id="mcdLogClear" type="button">清空</button></span></div></div>';
    refreshers.log = function () {
      renderLog();
      $('mcdLogQ').oninput = renderLog;
      $('mcdLogClear').onclick = function () { window.MCDEV.log.length = 0; renderLog(); };
      $('mcdLogCopy').onclick = function () {
        copyText(window.MCDEV.log.map(function (x) {
          return hhmmss(x.t) + ' [' + x.k + '] ' + x.m;
        }).join('\n'), '日志');
      };
    };
    return html;
  }
  function renderLog() {
    var box = $('mcdLog');
    if (!box) return;
    var qEl = $('mcdLogQ');
    var q = (qEl && qEl.value || '').toLowerCase();
    var list = window.MCDEV.log.filter(function (x) {
      return !q || String(x.m).toLowerCase().indexOf(q) >= 0;
    }).slice(-120);
    box.innerHTML = list.length ? list.map(function (x) {
      var c = x.k === 'error' ? '#ff9b9b' : x.k === 'warn' ? '#ffd479' : '#93a7bb';
      return '<b>' + hhmmss(x.t) + '</b> <span style="color:' + c + '">' + esc(x.m) + '</span>';
    }).join('\n') : '（没有日志）';
  }

  /* ---------------- 17. 异常 ---------------- (---------------- 17. exceptions ----------------) */
  function buildErr() {
    var html = ''
      + '<div class="mcd-s"><h4>未捕获异常</h4>'
      + ' <div class="mcd-log" id="mcdErrBox" style="max-height:300px">—</div>'
      + ' <div class="mcd-r" style="margin-top:4px"><span class="mcd-tip">含 Promise 拒绝</span>'
      + '  <span><button class="mcd-b sm" id="mcdErrCopy" type="button">复制</button>'
      + '  <button class="mcd-b sm warn" id="mcdErrClear" type="button">清空</button></span></div></div>'
      + '<div class="mcd-s"><h4>自测</h4>'
      + ' <div class="mcd-r"><span>抛一个同步异常</span><button class="mcd-b" id="mcdThrow" type="button">试</button></div>'
      + ' <div class="mcd-r"><span>抛一个 Promise 拒绝</span><button class="mcd-b" id="mcdReject" type="button">试</button></div>'
      + '</div>';
    refreshers.err = function () {
      renderErr();
      $('mcdErrClear').onclick = function () {
        window.MCDEV.errors.length = 0;
        renderErr();
        refreshBadge();
      };
      $('mcdErrCopy').onclick = function () {
        copyText(window.MCDEV.errors.map(function (x) {
          return hhmmss(x.t) + ' ' + x.m + (x.s ? '\n' + x.s : '');
        }).join('\n\n'), '异常');
      };
      $('mcdThrow').onclick = function () { setTimeout(function () { throw new Error('devtools 自测异常'); }, 0); };
      $('mcdReject').onclick = function () { Promise.reject(new Error('devtools 自测 Promise 拒绝')); };
    };
    return html;
  }
  function renderErr() {
    var box = $('mcdErrBox');
    if (!box) return;
    var e = window.MCDEV.errors.slice(-20).reverse();
    box.innerHTML = e.length ? e.map(function (x) {
      return '<b>' + hhmmss(x.t) + '</b> <span style="color:#ff9b9b">' + esc(x.m) + '</span>';
    }).join('\n') : '（没有异常）';
  }

  /* ---------------- 18. 存储 ---------------- (---------------- 18. storage ----------------) */
  function lsKeys() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        var v = localStorage.getItem(k) || '';
        out.push({ k: k, n: v.length, v: v });
      }
    } catch (e) {}
    return out.sort(function (a, b) { return b.n - a.n; });
  }
  function buildStore() {
    var ks = lsKeys();
    var total = ks.reduce(function (s, x) { return s + x.n; }, 0);
    var html = ''
      + '<div class="mcd-s"><h4>localStorage</h4>'
      + ' <div class="mcd-grid">'
      + '  <div class="mcd-kv"><u>键数量</u><b>' + ks.length + '</b></div>'
      + '  <div class="mcd-kv"><u>总字符</u><b>' + total.toLocaleString() + '</b></div>'
      + '</div>'
      + ' <div class="mcd-log" id="mcdLsBox" style="max-height:220px">' + esc(ks.map(function (x) {
        return ('      ' + x.n).slice(-7) + '  ' + x.k;
      }).join('\n') || '（空）') + '</div>'
      + ' <div class="mcd-r" style="margin-top:4px"><span class="mcd-tip">点某行看值</span>'
      + '  <span><button class="mcd-b sm" id="mcdLsExport" type="button">导出</button>'
      + '  <button class="mcd-b sm warn" id="mcdLsClear" type="button">清空</button></span></div>'
      + '</div>'
      + '<div class="mcd-s"><h4>功能开关备份</h4>'
      + ' <div class="mcd-grid">'
      + '  <div class="mcd-kv"><u>已备份开关</u><b id="mcdPrefsN">—</b></div>'
      + '  <div class="mcd-kv"><u>存放方式</u><b id="mcdPrefsBe">—</b></div>'
      + ' </div>'
      + ' <div class="mcd-r"><span>备份位置</span><em id="mcdPrefsPath" style="word-break:break-all;text-align:right">—</em></div>'
      + ' <div class="mcd-r"><span>本次启动补回</span><em id="mcdPrefsRestored">—</em></div>'
      + ' <div class="mcd-r"><span class="mcd-tip">开关被重置了？点恢复</span>'
      + '  <span style="display:flex;gap:6px;flex:0 0 auto"><button class="mcd-b sm" id="mcdPrefsSave" type="button">立即备份</button>'
      + '  <button class="mcd-b sm warn" id="mcdPrefsRecover" type="button">恢复</button></span></div>'
      + '</div>'
      + '<div class="mcd-s"><h4>其它</h4>'
      + ' <div class="mcd-r"><span>sessionStorage 键</span><em id="mcdSsN">—</em></div>'
      + ' <div class="mcd-r"><span>Cache Storage</span><em id="mcdCacheN">—</em></div>'
      + ' <div class="mcd-r"><span>IndexedDB</span><em id="mcdIdbN">—</em></div>'
      + ' <div class="mcd-r"><span>配额占用</span><em id="mcdQuota">—</em></div>'
      + ' <div class="mcd-r"><span>全部清掉并刷新</span><button class="mcd-b warn" id="mcdWipe" type="button">清</button></div>'
      + '</div>'
      + '<div class="mcd-s" id="mcdLsValBox" style="display:none"><h4>选中键的值</h4>'
      + '<div class="mcd-log" id="mcdLsVal" style="max-height:200px"></div></div>';
    refreshers.store = function () {
      (function () {
        var P = window.MCTPrefs;
        var beName = { android: '应用私有文件', desktop: '用户数据目录', web: '浏览器 IndexedDB' };
        if ($('mcdPrefsN')) $('mcdPrefsN').textContent = P ? String(P.keys().length) : '—';
        if ($('mcdPrefsBe')) {
          var b = P ? P.backend() : '';
          $('mcdPrefsBe').textContent = beName[b] || b || '—';
        }
        if ($('mcdPrefsPath')) {
          var p = '—';
          try {
            if (window.AndroidBridge && window.AndroidBridge.appDirPath) p = window.AndroidBridge.appDirPath() + '/mct-prefs.json';
            else if (window.McDesktop && window.McDesktop.prefsFile) p = window.McDesktop.prefsFile() || '用户数据目录/mct-prefs.json';
            else p = '浏览器 IndexedDB（mct-prefs）';
          } catch (e) { }
          $('mcdPrefsPath').textContent = p;
        }
        if ($('mcdPrefsRestored')) {
          var n = P ? P.restored : 0;
          $('mcdPrefsRestored').textContent = n ? ('已补回 ' + n + ' 项') : '无需补回';
        }
        if ($('mcdPrefsSave')) $('mcdPrefsSave').onclick = function () {
          var ok = window.MCTPrefs ? window.MCTPrefs.backup() : false;
          toast(ok ? '已备份 ' + window.MCTPrefs.keys().length + ' 项开关' : '备份失败，看看存储权限');
          openTab('store');
        };
        if ($('mcdPrefsRecover')) $('mcdPrefsRecover').onclick = function () {
          var got = window.MCTPrefs ? window.MCTPrefs.recover() : 0;
          if (!got) { toast('备份里没有缺的东西，不用恢复'); return; }
          toast('补回 ' + got + ' 项，刷新后生效');
          setTimeout(function () { try { location.reload(); } catch (e) { } }, 900);
        };
      })();
      $('mcdLsBox').onclick = function (ev) {
        var line = String(ev.target.textContent || '').replace(/^\s*\d+\s+/, '');
        if (!line) return;
        var v = null;
        try { v = localStorage.getItem(line); } catch (e) {}
        $('mcdLsValBox').style.display = '';
        $('mcdLsVal').textContent = v == null ? '（拿不到）' : v.slice(0, 4000);
      };
      $('mcdLsExport').onclick = function () {
        var o = {};
        lsKeys().forEach(function (x) { o[x.k] = x.v; });
        download('mcbox-storage-' + (ver || 'dev') + '.json', JSON.stringify(o, null, 2));
      };
      $('mcdLsClear').onclick = function () {
        if (!confirm('清空 localStorage？语言、开关等偏好会重置，存档文件不受影响。')) return;
        try { localStorage.clear(); } catch (e) {}
        console.log('[dev] localStorage 已清空');
        openTab('store');
      };
      $('mcdWipe').onclick = function () {
        if (!confirm('清空 localStorage / sessionStorage / Cache Storage 后刷新？存档文件不受影响。')) return;
        try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}
        try { if (window.caches) caches.keys().then(function (k) { k.forEach(function (x) { caches.delete(x); }); }); } catch (e) {}
        setTimeout(function () { location.reload(); }, 300);
      };
      try { $('mcdSsN').textContent = sessionStorage.length + ' 个'; } catch (e) {}
      try {
        if (window.caches) caches.keys().then(function (k) { $('mcdCacheN').textContent = k.length + ' 个'; });
        else $('mcdCacheN').textContent = '不支持';
      } catch (e) {}
      try {
        if (window.indexedDB && indexedDB.databases) {
          indexedDB.databases().then(function (d) {
            $('mcdIdbN').textContent = (d || []).length + ' 个';
          }, function () { $('mcdIdbN').textContent = '不可查'; });
        } else $('mcdIdbN').textContent = '不支持';
      } catch (e) {}
      try {
        if (navigator.storage && navigator.storage.estimate) {
          navigator.storage.estimate().then(function (e) {
            $('mcdQuota').textContent = fmtMB(e.usage || 0) + ' / ' + fmtMB(e.quota || 0);
          });
        }
      } catch (e) {}
    };
    return html;
  }

  /* ---------------- 19. 无障碍 ---------------- (---------------- 19. accessibility ----------------) */
  function media(map) {
    var lines = [];
    Object.keys(map).forEach(function (q) {
      var v = false;
      try { v = window.matchMedia(q).matches; } catch (e) {}
      lines.push((v ? '开  ' : '关  ') + map[q]);
    });
    return lines;
  }
  function buildA11y() {
    var lines = media({
      '(prefers-reduced-motion: reduce)': '减少动效',
      '(prefers-contrast: more)': '高对比度偏好',
      '(prefers-color-scheme: dark)': '系统深色',
      '(forced-colors: active)': '强制颜色（高对比模式）',
      '(prefers-reduced-transparency: reduce)': '减少透明（若支持）',
      '(pointer: coarse)': '粗指针（手指）',
    });
    var html = ''
      + '<div class="mcd-s"><h4>系统偏好</h4>'
      + '<div class="mcd-log" style="max-height:140px">' + esc(lines.join('\n')) + '</div></div>'
      + '<div class="mcd-s"><h4>字号缩放测试</h4>'
      + ' <div class="mcd-r"><span>根字号</span><em id="mcdFsV">—</em></div>'
      + ' <div class="mcd-r"><span>放大到 130%</span><button class="mcd-b" id="mcdFsBig" type="button">试</button></div>'
      + ' <div class="mcd-r"><span>恢复</span><button class="mcd-b" id="mcdFsReset" type="button">还原</button></div>'
      + ' <span class="mcd-tip">只改 html 的 font-size，用来粗看布局会不会被撑破（rem 才会跟）</span>'
      + '</div>'
      + '<div class="mcd-s"><h4>点击目标高亮</h4>'
      + ' <div class="mcd-r"><span>按钮/链接描边</span><button class="mcd-b" id="mcdTapHl" type="button">关</button></div>'
      + ' <span class="mcd-tip">看一下小按钮有没有小于 44×44 的手指友好尺寸</span>'
      + '</div>'
      + '<div class="mcd-s"><h4>读屏摘要</h4>'
      + ' <div class="mcd-log" style="max-height:120px">' + esc(a11ySummary()) + '</div></div>';
    refreshers.a11y = function () {
      if ($('mcdFsV')) $('mcdFsV').textContent = getComputedStyle(document.documentElement).fontSize;
      $('mcdFsBig').onclick = function () {
        document.documentElement.style.fontSize = '130%';
        $('mcdFsV').textContent = getComputedStyle(document.documentElement).fontSize;
        toast('已放大到 130%');
      };
      $('mcdFsReset').onclick = function () {
        document.documentElement.style.fontSize = '';
        $('mcdFsV').textContent = getComputedStyle(document.documentElement).fontSize;
        toast('已还原');
      };
      $('mcdTapHl').onclick = function () {
        var on2 = this.textContent !== '开';
        this.textContent = on2 ? '开' : '关';
        this.classList.toggle('on', on2);
        var cssEl = $('mcdTapCss');
        if (!on2) { if (cssEl) cssEl.remove(); return; }
        cssEl = document.createElement('style');
        cssEl.id = 'mcdTapCss';
        cssEl.textContent = 'button,a,input,select{outline:2px dashed rgba(255,190,80,.8) !important}';
        document.head.appendChild(cssEl);
      };
    };
    return html;
  }
  function a11ySummary() {
    var n = document.querySelectorAll('button').length;
    var img = document.querySelectorAll('img').length;
    var imgNoAlt = document.querySelectorAll('img:not([alt])').length;
    var h = document.querySelectorAll('h1,h2,h3').length;
    var small = 0;
    Array.prototype.forEach.call(document.querySelectorAll('button'), function (b) {
      var r = b.getBoundingClientRect();
      if (r.width && (r.width < 40 || r.height < 30)) small++;
    });
    return '按钮 ' + n + ' 个（偏小 ' + small + '）\n图片 ' + img + ' 张（缺 alt ' + imgNoAlt + '）\n标题 ' + h + ' 个';
  }

  /* ---------------- 20. 实验 ---------------- (---------------- 20. experiments ----------------) */
  var FLAGS = [
    { k: 'gl.fullRes', n: '画质锁 100%', d: '忽略自动降档，强制满分辨率（会掉帧，用来看清画质上限）' },
    { k: 'gl.noReflect', n: '关水面倒影', d: '把 reflEvery 设 0，水面只留天空色反光' },
    { k: 'gl.hud', n: '进 3D 自动开 HUD', d: '省得每次手点' },
    { k: 'net.delay', n: '网络延迟 800ms', d: '等效「慢速」开关，跨页保持' },
    { k: 'native.vulkan', n: 'Vulkan 渲染（预留）', d: '只是标记，管线还没写，打开不会改画面' },
  ];
  function readFlags() {
    try { return JSON.parse(localStorage.getItem('mctFlags') || '{}'); } catch (e) { return {}; }
  }
  function writeFlags(o) {
    try { localStorage.setItem('mctFlags', JSON.stringify(o)); } catch (e) {}
    window.MCFLAGS = o;
    applyFlags(o);
  }
  function applyFlags(o) {
    try {
      if (window.__mcdev && window.__mcdev.applyFlags) window.__mcdev.applyFlags(o);
    } catch (e) {}
    if (o['net.delay'] != null) NET.delay = o['net.delay'] ? 800 : 0;
  }
  function buildLab() {
    var f = readFlags();
    var html = '<div class="mcd-s"><h4>开关</h4>'
      + FLAGS.map(function (x) {
        return '<label class="mcd-flag"><input type="checkbox" data-flag="' + x.k + '"'
          + (f[x.k] ? ' checked' : '') + '>'
          + '<div><b>' + esc(x.n) + '</b><u>' + esc(x.d) + '</u></div></label>';
      }).join('')
      + '<span class="mcd-tip">只有接了线的开关会真的改行为，标「预留」的只记个标记。</span>'
      + '</div>'
      + '<div class="mcd-s"><h4>维护</h4>'
      + ' <div class="mcd-r"><span>重置所有开关</span><button class="mcd-b warn" id="mcdFlagReset" type="button">重置</button></div>'
      + ' <div class="mcd-r"><span>当前生效值</span><button class="mcd-b sm" id="mcdFlagShow" type="button">看</button></div>'
      + ' <div class="mcd-log" id="mcdFlagBox" style="display:none">—</div>'
      + '</div>';
    refreshers.lab = function () {
      Array.prototype.forEach.call(bodyEl.querySelectorAll('input[data-flag]'), function (cb) {
        cb.onchange = function () {
          var o = readFlags();
          o[cb.dataset.flag] = cb.checked;
          writeFlags(o);
          console.log('[dev] 开关 ' + cb.dataset.flag + ' = ' + cb.checked);
        };
      });
      $('mcdFlagReset').onclick = function () {
        writeFlags({});
        console.log('[dev] 开关已全部重置');
        openTab('lab');
      };
      $('mcdFlagShow').onclick = function () {
        var b = $('mcdFlagBox');
        b.style.display = b.style.display === 'none' ? '' : 'none';
        b.textContent = JSON.stringify(readFlags(), null, 2);
      };
    };
    return html;
  }

  /* ---------------- 21. 诊断 ---------------- (---------------- 21. diagnostics ----------------) */
  var lastChecks = null;
  function runChecks() {
    var out = [];
    var add = function (n, ok, d) { out.push({ n: n, ok: ok, d: String(d == null ? '' : d) }); };

    add('版本号读得到', !!ver, ver || '空');
    add('开发模式判定', on, window.MCDEV.why);
    add('WebGL 可用', readCaps().gl !== '无', readCaps().gl);
    add('原生桥（安卓）', HAS_BRIDGE ? true : 'skip', HAS_BRIDGE ? 'McExt 可用' : (window.McDesktop ? '桌面，跳过' : '纯网页，跳过'));
    add('剪贴板通道', clipChannel() !== 'exec', clipChannel());
    add('fetch 已挂钩', !!(window.fetch && window.fetch.__mcd), '网络记录用');
    add('日志采集', true, window.MCDEV.log.length + ' 条');
    add('长任务观察', !!window.PerformanceObserver, window.MCDEV.longtasks.length + ' 条');
    var lsOk = false;
    try { localStorage.setItem('__mcdT', '1'); lsOk = localStorage.getItem('__mcdT') === '1'; localStorage.removeItem('__mcdT'); } catch (e) {}
    add('localStorage 可写', lsOk, lsOk ? '正常' : '被拒');
    add('触摸输入', (navigator.maxTouchPoints || 0) > 0, (navigator.maxTouchPoints || 0) + ' 点');
    add('时区', true, Intl.DateTimeFormat().resolvedOptions().timeZone);
    add('在线状态', navigator.onLine, navigator.onLine ? '在线' : '离线');
    if (HAS_GL) {
      var hud = $('glInfo') ? String($('glInfo').textContent) : '';
      add('3D 预览已渲染', /个面/.test(hud), hud.slice(0, 40) || '无 HUD');
      var stt = $('glTestOut') ? String($('glTestOut').textContent || '') : '';
      add('原生自检有结果', !!stt && !/正在/.test(stt), stt ? stt.split('\n')[0].slice(0, 40) : '还没跑');
    }
    if (HAS_BRIDGE) {
      /* 原生返回的是一行 JSON：{"ok":true,"device":"PowerVR Rogue GE8320","api":"1.1.0"} (Native returns one line of JSON: {"ok":true,"device":"PowerVR Rogue GE8320","api":"1.1.0"})
         以前拿「已建」两个字去匹配，JSON 里根本没有这个词，所以真机明明通了也判红。（Matching used to look for a "created" word that never appears in the JSON, so working devices were reported red.） */
      var raw = '', vkOk = false, vkDetail = '没探到';
      try { raw = String(window.McExt.glVkProbe ? window.McExt.glVkProbe() : ''); } catch (e) {}
      if (raw) {
        var jo = null;
        try { jo = JSON.parse(raw); } catch (e) {}
        if (jo && typeof jo === 'object') {
          vkOk = jo.ok === true || !!jo.device;
          vkDetail = (jo.device || '未知设备')
            + (jo.api ? ' · Vulkan ' + jo.api : '')
            + (jo.ok ? ' · 探测通过' : (jo.why ? ' · ' + String(jo.why).slice(0, 40) : ' · 探测未通过'));
        } else {
          vkOk = /device 已建|已建/.test(raw);
          vkDetail = raw.slice(0, 60);
        }
      }
      add('Vulkan 设备', vkOk, vkDetail);
    }
    return out;
  }
  function buildDiag() {
    var html = ''
      + '<div class="mcd-s"><h4>一键检查</h4>'
      + ' <div class="mcd-r"><span>跑全部检查</span><button class="mcd-b" id="mcdChkRun" type="button">跑</button></div>'
      + ' <div class="mcd-r"><span>导出结果</span><button class="mcd-b" id="mcdChkExp" type="button">导出</button></div>'
      + ' <div id="mcdChkBox" class="mcd-log" style="max-height:320px">还没跑，点「跑」</div>'
      + '</div>'
      + '<div class="mcd-s"><h4>通道总览</h4>'
      + ' <div class="mcd-r"><span>页面</span><em>' + (HAS_GL ? '区块编辑器' : '主界面') + '</em></div>'
      + ' <div class="mcd-r"><span>桥</span><em>' + (HAS_BRIDGE ? 'McExt' : (window.McDesktop ? 'McDesktop' : '无')) + '</em></div>'
      + ' <div class="mcd-r"><span>剪贴板</span><em>' + clipChannel() + '</em></div>'
      + ' <div class="mcd-r"><span>异常 / 长任务 / 请求</span><em>'
      + window.MCDEV.errors.length + ' / ' + window.MCDEV.longtasks.length + ' / ' + window.MCDEV.net.length + '</em></div>'
      + '</div>';
    refreshers.diag = function () {
      var paint = function () {
        var box = $('mcdChkBox');
        if (!box) return;
        if (!lastChecks) { box.textContent = '还没跑，点上面的「跑」'; return; }
        box.innerHTML = lastChecks.map(function (c) {
          var mark = c.ok === 'skip' ? '－' : (c.ok ? '✓' : '✗');
          var cls = c.ok === 'skip' ? '' : (c.ok ? 'mcd-pass' : 'mcd-fail');
          return '<span class="' + cls + '">' + mark + ' ' + esc(c.n) + '</span>  <span style="color:#6d8299">'
            + esc(c.d) + '</span>';
        }).join('\n');
      };
      paint();
      $('mcdChkRun').onclick = function () {
        lastChecks = runChecks();
        paint();
        var bad = lastChecks.filter(function (c) { return c.ok === false; }).length;
        toast(bad ? (bad + ' 项没过') : '全部通过');
      };
      $('mcdChkExp').onclick = function () {
        if (!lastChecks) lastChecks = runChecks();
        download('mcbox-check-' + (ver || 'dev') + '.json', JSON.stringify({
          version: ver, when: new Date().toISOString(), checks: lastChecks,
        }, null, 2));
      };
    };
    return html;
  }

  /* ---------------- 22. 关于 ---------------- (---------------- 22. about ----------------) */
  function buildAbout() {
    var html = ''
      + '<div class="mcd-s"><h4>构建</h4>'
      + ' <div class="mcd-r"><span>版本</span><em>' + esc(ver || '未知') + '</em></div>'
      + ' <div class="mcd-r"><span>渠道</span><em>' + (on ? '内测（开发模式自动开）' : '正式') + '</em></div>'
      + ' <div class="mcd-r"><span>面板</span><em>devtools.js · 23 页</em></div>'
      + ' <div class="mcd-r"><span>页面</span><em>' + esc(location.pathname.split('/').slice(-2).join('/')) + '</em></div>'
      + '</div>'
      + '<div class="mcd-s"><h4>这套面板怎么工作的</h4>'
      + '<div class="mcd-log" style="max-height:210px;white-space:pre-wrap">'
      + esc('1. 只读版本号判断是不是内测，不改代码里的布尔值\n'
        + '2. 主界面和区块编辑器共用同一份 devtools.js，靠能力探测决定某页显示什么\n'
        + '3. 采集（console / 异常 / 长任务 / 请求 / 帧率）在正式版也跑，只是不注入界面\n'
        + '4. iframe 嵌入（?embed=1）不注入，避免 fixed 定位被裁\n'
        + '5. 复制优先走原生剪贴板，WebView 的 file:// 不是安全上下文\n'
        + '6. 所有「导出」都是网页内 blob 下载，不碰存档本体')
      + '</div></div>'
      + '<div class="mcd-s"><h4>更新摘要</h4>'
      + '<div class="mcd-log" style="max-height:180px;white-space:pre-wrap">'
      + esc('beta35  渲染页新增「3D 后端」：强制 OpenGL / 强制 Vulkan。安卓走原生渲染器（EGL GLES3 / Vulkan 交换链），桌面走 ANGLE 启动参数；强制后起不来会自动退回跟随系统\n'
        + 'beta34  23 页；新增「编程」页：内置扩展工坊，可视化拼工具或纯代码，加载后重启即生效；扩展沙箱 + 失败自动停用 + 安全模式\n'
        + 'beta27  22 页；复制改走原生剪贴板；新增设备/帧率/纹理/网格/世界/剪贴板/文件/控制台/按键/无障碍/诊断/关于\n'
        + 'beta26  10 页；主界面与编辑器共用；异常/网络/存储/实验\n'
        + 'beta25  3 页；面板搬到主界面\n'
        + 'beta24  首次加入开发者选项，按版本号自动判定')
      + '</div></div>'
      + '<div class="mcd-s"><h4>复制</h4>'
      + ' <div class="mcd-r"><span>版本 + 页面 + 通道</span><button class="mcd-b" id="mcdAboutCopy" type="button">复制</button></div>'
      + '</div>';
    refreshers.about = function () {
      $('mcdAboutCopy').onclick = function () {
        copyText('MC工具箱 ' + (ver || '未知') + ' · ' + (HAS_GL ? '编辑器' : '主界面')
          + ' · 剪贴板 ' + clipChannel() + ' · ' + navigator.userAgent, '版本信息');
      };
    };
    return html;
  }

  /* ---------------- 23. 编程（扩展工坊） ---------------- (---------------- 23. programming (extension studio) ----------------) */
  function buildExt() {
    var D = window.MCTDev;
    var list = (D && D.list) ? D.list() : [];
    var html = ''
      + '<div class="mcd-s"><h4>扩展工坊</h4>'
      + ' <div class="mcd-r"><span>一句话</span><em>在软件里拼一个工具，点加载 → 自动重启 → 工具中心多一张卡</em></div>'
      + ' <div class="mcd-r"><span>打开工坊</span><button class="mcd-b" id="mcdExtOpen" type="button">进入</button></div>'
      + ' <div class="mcd-r"><span>安全模式重启</span><button class="mcd-b" id="mcdExtSafe" type="button">只用核心</button></div>'
      + '</div>'
      + '<div class="mcd-s"><h4>已装扩展 · ' + list.length + '</h4>';
    if (!list.length) {
      html += '<div class="mcd-log">还空着。进工坊点「+ 新建」，加一个「弹一句提示」就能跑。</div>';
    } else {
      list.forEach(function (p) {
        html += ' <div class="mcd-r"><span>' + esc(p.icon || '\u2726') + ' ' + esc(p.name || '未命名')
          + ' <em style="color:' + (p.enabled ? '#7ddc9a' : '#8b93a7') + '">' + (p.enabled ? '启用' : '停用')
          + (p.fails ? ' · 失败 ' + p.fails : '') + '</em></span>'
          + '<span style="flex:0 0 auto;display:flex;gap:4px">'
          + '<button class="mcd-b" data-ext="run" data-id="' + esc(p.id) + '" type="button">跑</button>'
          + '<button class="mcd-b" data-ext="sw" data-id="' + esc(p.id) + '" type="button">' + (p.enabled ? '停' : '启') + '</button>'
          + '<button class="mcd-b warn" data-ext="del" data-id="' + esc(p.id) + '" type="button">删</button>'
          + '</span></div>';
      });
    }
    html += '</div>';
    var logs = (D && D.readLog) ? D.readLog().slice(-14).reverse() : [];
    html += '<div class="mcd-s"><h4>扩展日志 · 最近 ' + logs.length + ' 条</h4>'
      + '<div class="mcd-log" style="max-height:150px;white-space:pre-wrap">'
      + (logs.length ? logs.map(function (l) {
        return (l.l === 'err' ? '\u2717 ' : (l.l === 'sys' ? '\u00b7 ' : '\u2713 '))
          + new Date(l.t).toLocaleTimeString() + '  ' + esc(l.m);
      }).join('\n') : '（还没有）')
      + '</div>'
      + ' <div class="mcd-r"><span>清空日志</span><button class="mcd-b" id="mcdExtClr" type="button">清</button></div>'
      + '</div>';
    refreshers.ext = function () {
      var o = $('mcdExtOpen');
      if (o) o.onclick = function () {
        if (window.mctOpenDevStudio) { window.mctOpenDevStudio(); panel.classList.remove('on'); }
        else toast('工坊脚本没加载');
      };
      var s2 = $('mcdExtSafe');
      if (s2) s2.onclick = function () {
        try { sessionStorage.setItem('mct.dev.safe', '1'); } catch (e) {}
        location.reload();
      };
      var c = $('mcdExtClr');
      if (c) c.onclick = function () { if (window.MCTDev) window.MCTDev.clearLog(); openTab('ext'); };
      Array.prototype.forEach.call(bodyEl.querySelectorAll('[data-ext]'), function (b) {
        b.onclick = function () {
          if (!window.MCTDev) return;
          var id = b.getAttribute('data-id'), act = b.getAttribute('data-ext');
          if (act === 'run') {
            var r = window.MCTDev.run(window.MCTDev.get(id));
            toast(r && r.ok ? '跑完了' : ('出错：' + (r && r.msg || '未知')));
          } else if (act === 'sw') {
            var p2 = window.MCTDev.get(id);
            window.MCTDev.toggle(id, !p2.enabled);
            toast(p2.enabled ? '已停用' : '已启用');
            openTab('ext');
          } else if (act === 'del') {
            if (!confirm('删掉这个扩展？')) return;
            window.MCTDev.remove(id);
            openTab('ext');
          }
        };
      });
    };
    return html;
  }

  /* ---------------- 诊断包 / 徽标 ---------------- (---------------- diagnostic bundle / badge ----------------) */
  function collectDiag() {
    var caps = readCaps();
    return JSON.stringify({
      version: ver, dev: on, why: window.MCDEV.why,
      when: new Date().toISOString(), page: location.href,
      ua: navigator.userAgent, dpr: window.devicePixelRatio,
      screen: screen.width + 'x' + screen.height,
      viewport: innerWidth + 'x' + innerHeight,
      cores: navigator.hardwareConcurrency, mem: navigator.deviceMemory || null,
      clip: clipChannel(),
      caps: {
        gl: caps.gl, renderer: caps.unmaskedRenderer || caps.renderer,
        vendor: caps.unmaskedVendor || caps.vendor, maxTex: caps.maxTex, exts: caps.exts.length,
      },
      perf: window.__glPerf
        ? { shown: window.__glPerf.shown, fps: window.__glPerf.fps, ema: window.__glPerf.ema, res: window.__glPerf.res }
        : null,
      fpsSamples: window.MCDEV.fps.slice(-60),
      flags: readFlags(),
      hud: $('glInfo') ? $('glInfo').textContent : '',
      gpu: $('glGpu') ? $('glGpu').textContent : '',
      selfTest: $('glTestOut') ? $('glTestOut').textContent.slice(0, 4000) : '',
      checks: lastChecks,
      errors: window.MCDEV.errors.slice(-30),
      longtasks: window.MCDEV.longtasks.slice(-30),
      net: window.MCDEV.net.slice(-40),
      logs: window.MCDEV.log.slice(-90),
      clips: window.MCDEV.clips.slice(-20),
    }, null, 2);
  }

  function refreshBadge() {
    var n = window.MCDEV.errors.length;
    fab.classList.toggle('has', n > 0);
    fab.querySelector('i').textContent = n > 99 ? '99+' : n;
  }
  window.__mcdevRender = function () {
    if (!panel.classList.contains('on')) { refreshBadge(); return; }
    try {
      if (current === 'log') renderLog();
      else if (current === 'err') renderErr();
      else if (current === 'net') renderNet();
      else if (refreshers[current]) refreshers[current]();
      refreshBadge();
    } catch (e) {}
  };

  /* 实验页勾了「进 3D 自动开 HUD」时，区块编辑器那边会发这个事件 (When "auto-enable HUD in 3D" is ticked on the experiments page, the chunk editor fires this event) */
  window.addEventListener('mcd:hud-on', function () {
    if (!hudOn) toggleHud(null);
  });

  window.MCFLAGS = readFlags();
  applyFlags(window.MCFLAGS);

  refreshBadge();
})();