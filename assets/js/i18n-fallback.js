/*!
 * MC工具箱 界面兜底翻译（1.2.9.4）（* MC Toolbox UI fallback translation (1.2.9.4)）
 * 作用：把没能被主程序词表覆盖的中文原文，按「当前语言 → 英文 → 原样」的顺序就地替换。（* Purpose: replace Chinese source text that the main dictionary does not cover, in the order "current language -> English -> verbatim".）
 *   · 只处理纯文本节点与 title / placeholder / aria-label，不碰 HTML 结构；（* · Only text nodes and title / placeholder / aria-label are handled; HTML structure is never touched;）
 *   · 跳过 pre / code / textarea / script / style 与 [data-noi18n] 区域；（* · pre / code / textarea / script / style and [data-noi18n] regions are skipped;）
 *   · MutationObserver 持续接管动态插入的面板、弹窗、Toast，因此新加的界面也不会漏；（* · a MutationObserver keeps handling dynamically inserted panels, modals and toasts, so new UI is covered too;）
 *   · 中文界面（zh_CN）不做任何替换，保持原文。（* · the Chinese UI (zh_CN) is left untouched.）
 */
(function () {
  if (window.__mctI18nFallback) return;
  window.__mctI18nFallback = 1;

  var LOCALES = ['zh_CN', 'zh_TW', 'en_US', 'en_GB', 'ja_JP', 'ko_KR', 'fr_FR', 'de_DE', 'es_ES', 'es_MX',
    'pt_BR', 'pt_PT', 'ru_RU', 'it_IT', 'pl_PL', 'tr_TR', 'nl_NL', 'sv_SE', 'da_DK', 'nb_NO', 'fi_FI',
    'cs_CZ', 'hu_HU', 'ro_RO', 'bg_BG', 'el_GR', 'uk_UA', 'id_ID', 'vi_VN', 'th_TH', 'ar_SA', 'he_IL', 'hi_IN'];

  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, PRE: 1, CODE: 1, TEXTAREA: 1, NOSCRIPT: 1, SVG: 1, MATH: 1 };
  var HAN = /[\u4e00-\u9fa5]/;
  var ATTRS = ['title', 'placeholder', 'aria-label'];

  function resolveLocale() {
    var saved = null;
    try { saved = localStorage.getItem('mcbeLang'); } catch (e) {}
    if (saved && saved !== 'auto' && LOCALES.indexOf(saved) >= 0) return saved;
    // 桌面壳（Windows/Linux）会把系统语言放在 ?syslocale= 里带进来。
    // Electron 的 navigator.language 经常是 en-US，跟系统设置对不上，所以这里先认它。
    try {
      var m = /[?&]syslocale=([^&#]+)/.exec(String(location.search || ''));
      if (m) {
        var q = decodeURIComponent(m[1]).replace('-', '_');
        var k;
        if (LOCALES.indexOf(q) >= 0) return q;
        for (k = 0; k < LOCALES.length; k++) if (LOCALES[k].toLowerCase() === q.toLowerCase()) return LOCALES[k];
        var b = q.toLowerCase().split('_')[0];
        if (b === 'zh') return /tw|hk|mo|hant/.test(q.toLowerCase()) ? 'zh_TW' : 'zh_CN';
        for (k = 0; k < LOCALES.length; k++) if (LOCALES[k].toLowerCase().split('_')[0] === b) return LOCALES[k];
      }
    } catch (e) { }
    var nav = String(navigator.language || 'zh_CN').replace('-', '_');
    if (LOCALES.indexOf(nav) >= 0) return nav;
    var i;
    for (i = 0; i < LOCALES.length; i++) if (LOCALES[i].toLowerCase() === nav.toLowerCase()) return LOCALES[i];
    var short = nav.toLowerCase().split('_')[0];
    for (i = 0; i < LOCALES.length; i++) if (LOCALES[i].toLowerCase().split('_')[0] === short) return LOCALES[i];
    return 'zh_CN';
  }

  var locale = resolveLocale();
  if (locale === 'zh_CN') return;

  var dict = (window.MCBE_LANG && window.MCBE_LANG[locale]) || {};
  var en = (window.MCBE_LANG && window.MCBE_LANG.en_US) || {};
  // 繁体与英文各自优先，最终都回落到英文 (Traditional Chinese and English take priority in turn, both falling back to English)
  var chain = [dict];
  if (locale !== 'en_US' && locale !== 'en_GB') chain.push(en);
  if (locale !== 'zh_CN' && locale !== 'zh_TW') chain.push(window.MCBE_LANG && window.MCBE_LANG.zh_TW);

  var cache = Object.create(null);
  function lookup(key) {
    if (key in cache) return cache[key];
    var val = null;
    for (var i = 0; i < chain.length; i++) {
      var d = chain[i];
      if (d && typeof d[key] === 'string' && d[key] && d[key] !== key) { val = d[key]; break; }
    }
    cache[key] = val;
    return val;
  }

  function tr(text) {
    var lead = /^\s*/.exec(text)[0];
    var tail = /\s*$/.exec(text)[0];
    var core = text.slice(lead.length, text.length - tail.length);
    if (!core || !HAN.test(core)) return null;
    var hit = lookup(core);
    if (hit && hit !== core) return lead + hit + tail;
    // 「跟随系统（Deutsch）」这类「词条 + 括注」：只译前缀，括注原样保留 ("Follow system (Deutsch)" style "entry plus parenthetical": translate only the prefix and keep the parenthetical verbatim)
    var m = /^(.{1,40}?)([((][^（）()]*[）)])$/.exec(core);
    if (m) {
      var base = lookup(m[1].trim());
      if (base) return lead + base + m[2] + tail;
    }
    return null;
  }

  var busy = false;
  function scanText(root) {
    if (!root) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentNode;
        if (!p || SKIP_TAGS[p.nodeName]) return NodeFilter.FILTER_REJECT;
        if (p.closest && p.closest('[data-noi18n]')) return NodeFilter.FILTER_REJECT;
        if (p.isContentEditable) return NodeFilter.FILTER_REJECT;
        return HAN.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    var list = [];
    while (walker.nextNode()) list.push(walker.currentNode);
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      var out = tr(n.nodeValue);
      if (out !== null && out !== n.nodeValue) n.nodeValue = out;
    }
  }

  function scanAttrs(root) {
    if (!root || !root.querySelectorAll) return;
    var nodes = root.querySelectorAll('[title],[placeholder],[aria-label]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.closest && el.closest('[data-noi18n]')) continue;
      for (var a = 0; a < ATTRS.length; a++) {
        var v = el.getAttribute(ATTRS[a]);
        if (!v || !HAN.test(v)) continue;
        var out = tr(v);
        if (out !== null && out !== v) el.setAttribute(ATTRS[a], out);
      }
    }
  }

  function sweep(root) {
    if (busy) return;
    busy = true;
    try {
      scanText(root || document.body);
      scanAttrs(root || document.body);
    } catch (e) {}
    busy = false;
  }

  var pending = null;
  function schedule() {
    if (pending) return;
    pending = requestAnimationFrame(function () {
      pending = null;
      sweep(document.body);
    });
  }

  function boot() {
    sweep(document.body);
    setTimeout(function () { sweep(document.body); }, 300);
    setTimeout(function () { sweep(document.body); }, 1200);
    if (window.MutationObserver && document.body) {
      new MutationObserver(function (recs) {
        for (var i = 0; i < recs.length; i++) {
          var r = recs[i];
          if (r.type === 'childList' && (r.addedNodes.length || r.removedNodes.length)) return schedule();
          if (r.type === 'characterData') return schedule();
        }
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    }
    document.addEventListener('mct:lang', function () { location.reload(); });
  }


  window.mctI18nNow = function (el) { try { sweep(el || document.body); } catch (e) {} };

  /* 供内嵌页面（如区块编辑器 iframe）在拿到词表后手动触发一次 (Lets embedded pages (such as the chunk editor iframe) trigger one pass manually once they have the dictionary) */
  window.mctI18nApply = function (d, loc, enD, twD) {
    if (d && typeof d === 'object') window.MCBE_LANG = window.MCBE_LANG || {}, window.MCBE_LANG[loc || locale] = d;
    if (enD) window.MCBE_LANG = window.MCBE_LANG || {}, window.MCBE_LANG.en_US = enD, en = enD;
    if (twD) window.MCBE_LANG = window.MCBE_LANG || {}, window.MCBE_LANG.zh_TW = twD;
    locale = loc || locale;
    dict = (window.MCBE_LANG && window.MCBE_LANG[locale]) || {};
    chain = [dict];
    if (locale !== 'en_US' && locale !== 'en_GB') chain.push(en);
    chain.push(window.MCBE_LANG && window.MCBE_LANG.zh_TW);
    cache = Object.create(null);
    sweep(document.body);
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
