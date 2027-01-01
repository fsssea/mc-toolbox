/* ===================================================================
 * app-name.js —— 软件名跟着系统语言走（1.3.0-beta24）
 * -------------------------------------------------------------------
 * 以前名字是写死的「MC工具箱」：安卓桌面图标叫这个、Windows 标题栏叫这个、
 * Linux 应用菜单叫这个、浏览器标签也叫这个。系统是英文/日文/韩文的用户，
 * 看到的还是中文名。
 *
 * 现在这一层只做一件事：按当前语言给出名字，然后把四处一起改掉——
 *   浏览器标签标题（document.title）
 *   界面左上角的大标题（header 里的 h1，内测版的角标也跟着翻）
 *   PWA 安装名（换 manifest，安卓/Chrome 装到桌面用的就是它）
 *   Android / Windows / Linux 的壳那边另有各自的本地化，见打包脚本
 *
 * 语言从 lang-resolve.js 拿（window.MCTLang.resolved()），它已经把
 * 「跟随系统 / 明确选定」两种情况算好了；没有它就直接看 navigator。
 * =================================================================== */
(function (w, d) {
  'use strict';
  if (w.MCTAppName) return;

  /* 软件名：拉丁语系统一 MC Toolbox，中文两种写法一致，日韩各有写法 */
  var NAME = {
    zh_CN: 'MC工具箱', zh_TW: 'MC工具箱',
    ja_JP: 'MCツールボックス', ko_KR: 'MC 툴박스',
    ru_RU: 'MC Toolbox', uk_UA: 'MC Toolbox', bg_BG: 'MC Toolbox', el_GR: 'MC Toolbox',
    ar_SA: 'MC Toolbox', he_IL: 'MC Toolbox', hi_IN: 'MC Toolbox', th_TH: 'MC Toolbox',
    vi_VN: 'MC Toolbox', id_ID: 'MC Toolbox'
  };
  /* 「内测版」这个角标：中文两套、日韩、其余用 Beta */
  var BADGE = {
    zh_CN: '内测版', zh_TW: '內測版',
    ja_JP: 'ベータ', ko_KR: '베타'
  };

  var SYSQ = (function () {
    try {
      var m = /[?&]syslocale=([^&#]+)/.exec(String((w.location && w.location.search) || ''));
      if (!m) return '';
      var q = decodeURIComponent(m[1]).replace(/_/g, '-').toLowerCase();
      if (q.indexOf('zh') === 0) return /hant|tw|hk|mo/.test(q) ? 'zh_TW' : 'zh_CN';
      if (q.indexOf('ja') === 0) return 'ja_JP';
      if (q.indexOf('ko') === 0) return 'ko_KR';
      if (q.indexOf('en') === 0) return 'en_US';
      return '';
    } catch (e) { return ''; }
  })();

  function lang() {
    if (SYSQ) return SYSQ;
    try {
      if (w.MCTLang && typeof w.MCTLang.resolved === 'function') {
        var c = w.MCTLang.resolved();
        if (c) return c;
      }
    } catch (e) { }
    try {
      var n = (navigator.languages && navigator.languages[0]) || navigator.language || '';
      n = String(n).toLowerCase();
      if (n.indexOf('zh') === 0) return /hant|tw|hk|mo/.test(n) ? 'zh_TW' : 'zh_CN';
      if (n.indexOf('ja') === 0) return 'ja_JP';
      if (n.indexOf('ko') === 0) return 'ko_KR';
      if (n.indexOf('en') === 0) return 'en_US';
    } catch (e) { }
    return 'zh_CN';
  }

  function name(l) { return NAME[l || lang()] || 'MC Toolbox'; }
  function badge(l) { return BADGE[l || lang()] || 'Beta'; }

  function version() {
    try {
      if (w.MCT_APP_VER) return String(w.MCT_APP_VER).split('-')[0];
    } catch (e) { }
    var t = String(d.title || '');
    var m = t.match(/\d+\.\d+\.\d+(?:\.\d+)?/);
    return m ? m[0] : '';
  }

  /* PWA 的安装名来自 manifest，改不了运行时，所以备了几份按语言换 link */
  function manifestFor(l) {
    var map = { zh_CN: 'manifest.webmanifest', zh_TW: 'manifest.zh_TW.webmanifest', en_US: 'manifest.en.webmanifest', ja_JP: 'manifest.ja.webmanifest', ko_KR: 'manifest.ko.webmanifest' };
    var base = map[l];
    if (!base) return;
    try {
      var link = d.querySelector('link[rel="manifest"]');
      if (link && link.getAttribute('href') !== base) link.setAttribute('href', base);
    } catch (e) { }
  }

  function apply() {
    var l = lang();
    var nm = name(l), bg = badge(l), v = version();

    /* 标题：名字 + 角标 + 版本；网页版和桌面窗口标题都吃这一条 */
    try {
      d.title = nm + ' ' + bg + (v ? (' ' + v) : '');
    } catch (e) { }

    /* 左上角大标题：名字单独放一个小标签，打上 data-noi18n。
       主程序自带一层「中文自动翻成当前语言」的兜底翻译，它会把「MC工具箱」
       翻成 MC Toolbox（繁体词表里就是这么写的），两边会互相改写、抖个不停。
       打上 data-noi18n 之后那层就不碰它了，名字只有这里说了算。 */
    try {
      var h1 = d.querySelector('header h1, .hdrtop h1');
      if (h1) {
        var badgeEl = h1.querySelector('span:not(.mct-appname)');
        var nameEl = h1.querySelector('.mct-appname');
        if (!nameEl) {
          nameEl = d.createElement('span');
          nameEl.className = 'mct-appname';
          nameEl.setAttribute('data-noi18n', '1');
          var first = h1.firstChild;
          if (first && first.nodeType === 3) first.nodeValue = '';
          h1.insertBefore(nameEl, h1.firstChild);
        }
        if (nameEl.textContent !== nm) nameEl.textContent = nm;
        if (badgeEl) {
          badgeEl.setAttribute('data-noi18n', '1');
          if (badgeEl.textContent !== bg) badgeEl.textContent = bg;
        }
      }
    } catch (e) { }

    manifestFor(l);

    /* 桌面/安卓壳里如果问「软件叫什么」，回答这个 */
    try {
      if (w.McExt && typeof w.McExt.setTitle === 'function') w.McExt.setTitle(nm);
    } catch (e) { }
  }

  apply();
  if (d.readyState === 'loading') {
    d.addEventListener('DOMContentLoaded', apply);
  }
  /* 用户在语言下拉里一换，主程序只改 <html lang>，不刷新页面。
     盯着这个属性变化，标题和大标题就跟着换（同时也认 mctlang 事件） */
  w.addEventListener('mctlang', apply);
  try {
    var moL = new MutationObserver(function () { apply(); });
    moL.observe(d.documentElement, { attributes: true, attributeFilter: ['lang'] });
  } catch (e) { }

  /* 主程序重新渲染标题时会把 h1 的文字和 <title> 再写一遍，
     盯住这两处，被盖回旧的写死名字就立刻改回来（防抖，不会打架） */
  try {
    var pend = 0;
    var guard = function () {
      if (pend) return;
      pend = setTimeout(function () {
        pend = 0;
        var l = lang(), nm = name(l), bg = badge(l);
        var h1 = d.querySelector('header h1, .hdrtop h1');
        var nm2 = h1 && h1.querySelector('.mct-appname');
        if (nm2 ? nm2.textContent !== nm : h1) apply();
        var bd = h1 && h1.querySelector('span:not(.mct-appname)');
        if (bd && bd.textContent !== bg) bd.textContent = bg;
      }, 80);
    };
    var moH = new MutationObserver(guard);
    var h1w = d.querySelector('header h1, .hdrtop h1');
    /* 盯整块页头：主程序有时是整段 innerHTML 重刷，h1 元素会被换掉，
       只盯旧节点就盯丢了 */
    var head = h1w && h1w.parentElement;
    if (head) moH.observe(head, { childList: true, characterData: true, subtree: true });
    else if (h1w) moH.observe(h1w, { childList: true, characterData: true, subtree: true });
    var tEl = d.querySelector('title');
    if (tEl) moH.observe(tEl, { childList: true, characterData: true, subtree: true });
    /* 兜底：少数地方是换掉整个 <title> 或整块页头，观察器瞄不到，隔一会儿校一次 */
    setInterval(guard, 1200);
  } catch (e) { }
  setTimeout(apply, 800);

  w.MCTAppName = {
    lang: lang,
    name: name,
    badge: badge,
    version: version,
    apply: apply
  };
})(window, document);
