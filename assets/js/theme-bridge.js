/* ===================================================================
 * theme-bridge.js —— 主题的「补漏层」（1.3.0-beta24）
 * -------------------------------------------------------------------
 * 主程序里已经有一套主题：auto / light / dark / time / eye，方向是把
 * <html data-theme="…"> 改掉，再由 style.css 里的 CSS 变量整体换色。
 *
 * 但这套东西有三个漏的地方，这个文件专门补：
 *
 *   1. 「按现实时间」只在内存里每 60 秒算一次。手机锁屏一夜、早上打开还是
 *      昨晚的黑；切到别的应用再回来也不会重算。这里补上看门狗：可见性变化、
 *      窗口重新聚焦、每 30 秒各查一次，到点就按当前钟点换。
 *
 *   2. 换色只换了 CSS 变量，浏览器原生控件（下拉框、滚动条、输入框光标）还
 *      按系统配色走。这里补 color-scheme：深色 → dark，白天/护眼 → light。
 *
 *   3. 画布里的东西不吃 CSS 变量（3D 预览、俯视图、结构预览是直接往 canvas
 *      涂色）。护眼模式以前只给两块 canvas 加了滤镜，这次统一给所有画布加。
 *
 * 对外只暴露 window.MCTTheme：
 *   name()        当前设置（auto/light/dark/time/eye）
 *   resolved()    真正生效的那套（light/dark/eye）
 *   watch(fn)     主题变了就叫你一声（返回取消函数）
 *   palette()     当前生效主题的关键色，给需要画 canvas 的模块用
 * =================================================================== */
(function (w, d) {
  'use strict';
  if (w.MCTTheme) return;

  var KEY = 'mcbeTheme';
  var VALID = { auto: 1, light: 1, dark: 1, time: 1, eye: 1 };

  function readName() {
    try {
      var v = String(localStorage.getItem(KEY) || 'auto');
      return VALID[v] ? v : 'auto';
    } catch (e) { return 'auto'; }
  }

  function clockSplit(h) {
    /* 7:00–18:59 算白天，其余算黑夜（跟主程序里的判断一致） */
    return (h >= 7 && h < 19) ? 'light' : 'dark';
  }

  function resolve(name) {
    if (name === 'light' || name === 'dark' || name === 'eye') return name;
    if (name === 'time') return clockSplit(new Date().getHours());
    try {
      return (w.matchMedia && w.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
    } catch (e) { return 'dark'; }
  }

  /* 三套主题的关键色，给 canvas 用；跟 style.css 里的变量值保持一致 */
  var PAL = {
    dark: { bg: '#0c1015', bg2: '#080b10', panel: '#12171f', line: '#233040', fg: '#e7edf6', fg2: '#c3cedd', sub: '#8b97a9', accent: '#2ad4bb' },
    light: { bg: '#f6f7f4', bg2: '#eef0eb', panel: '#ffffff', line: '#dde3db', fg: '#16211f', fg2: '#2c3a37', sub: '#5a6862', accent: '#0d7d70' },
    eye: { bg: '#e9efe1', bg2: '#e2e8d9', panel: '#f3f7ec', line: '#cedbc4', fg: '#232d21', fg2: '#37422f', sub: '#586450', accent: '#2f7a4d' }
  };

  var listeners = [];
  var last = null;

  function current() {
    var ds = d.documentElement;
    return (ds && ds.dataset && ds.dataset.theme) || resolve(readName());
  }

  /* 把「现在生效的那套」落到 html 上，并同步浏览器原生控件配色与状态栏色 */
  function sync(force) {
    var name = readName();
    var th = resolve(name);
    var ds = d.documentElement;
    if (force || !ds.dataset.theme || ds.dataset.theme !== th) ds.dataset.theme = th;
    ds.style.colorScheme = (th === 'dark') ? 'dark' : 'light';
    var meta = d.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', th === 'dark' ? '#0b0f15' : (th === 'eye' ? '#e9f0e3' : '#f4f6fa'));
    if (last !== th) {
      last = th;
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](th, name); } catch (e) { }
      }
      try { w.dispatchEvent(new CustomEvent('mcttheme', { detail: { theme: th, setting: name } })); } catch (e) { }
    }
  }

  function watch(fn) {
    if (typeof fn === 'function') listeners.push(fn);
    return function () {
      var i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  /* ---------------- 看门狗：时间主题到点就换 ---------------- */
  function tick() { if (readName() === 'time') sync(); }

  var timer = setInterval(tick, 30000);
  try { if (timer && timer.unref) timer.unref(); } catch (e) { }

  d.addEventListener('visibilitychange', function () {
    if (!d.hidden) { sync(); tick(); }
  });
  w.addEventListener('focus', tick);
  w.addEventListener('pageshow', tick);

  /* 用户在下拉框里换了主题（主程序自己会写 dataset 和 localStorage），
     这里跟着重算一遍：一是补 color-scheme，二是通知监听者 */
  try {
    var mo = new MutationObserver(function () { sync(); });
    mo.observe(d.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  } catch (e) { }

  /* 首帧：主程序那段是打包时压缩过的，可能比这个文件晚执行，所以先跑一次，
     DOM 就绪再跑一次，确保 color-scheme / meta 一定落上 */
  sync();
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', function () { sync(); });
  setTimeout(function () { sync(); }, 600);

  w.MCTTheme = {
    KEY: KEY,
    name: readName,
    resolved: current,
    resolve: resolve,
    sync: sync,
    watch: watch,
    palette: function () { return PAL[current()] || PAL.dark; },
    /* 护眼统一滤镜：画布类元素在 eye 主题下走这个 */
    canvasFilter: function () {
      return current() === 'eye' ? 'sepia(.18) saturate(.85) brightness(.97)' : '';
    }
  };
})(window, document);
