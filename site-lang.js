/*!
 * MC工具箱 站内 33 语言运行时（官网 / 下载页 / 文档 / 反馈 / 工具页共用）
 *
 * 词表来源：app/lang/<locale>_language.js（33 份，键名就是简体中文原文）。
 * 本脚本做四件事：
 *   1. 按需加载 33 个 locale 词表（当前语言 + en_US，切到哪种再载哪种）；
 *   2. 给页面注入语言切换器（右下角浮动下拉），选择写进 localStorage；
 *   3. 把页面上能对上词表的文字 / placeholder / title / aria-label 换成当前语言，
 *      每个节点记一份原文，来回切换不会越翻越乱；
 *   4. 阿拉伯语、希伯来语切 RTL。
 *
 * 用法：<script src="site-lang.js" data-lang-base="app/lang/"></script>
 *      工具页等深层目录：data-lang-base="../../lang/"
 * 覆盖：data-i18n="键"（强制按词表替换该元素）、data-i18n-skip（跳过该子树）
 *      data-no-box（本页已有自己的语言下拉，不要浮动按钮）
 */
(function () {
  var LOCALES = [
    ["zh_CN", "简体中文"], ["zh_TW", "繁體中文"], ["en_US", "English"],
    ["en_GB", "English (UK)"], ["ja_JP", "日本語"], ["ko_KR", "한국어"],
    ["fr_FR", "Français"], ["de_DE", "Deutsch"], ["es_ES", "Español"],
    ["es_MX", "Español (MX)"], ["pt_BR", "Português (BR)"], ["pt_PT", "Português (PT)"],
    ["ru_RU", "Русский"], ["it_IT", "Italiano"], ["pl_PL", "Polski"],
    ["tr_TR", "Türkçe"], ["nl_NL", "Nederlands"], ["sv_SE", "Svenska"],
    ["da_DK", "Dansk"], ["nb_NO", "Norsk bokmål"], ["fi_FI", "Suomi"],
    ["cs_CZ", "Čeština"], ["hu_HU", "Magyar"], ["ro_RO", "Română"],
    ["bg_BG", "Български"], ["el_GR", "Ελληνικά"], ["uk_UA", "Українська"],
    ["id_ID", "Bahasa Indonesia"], ["vi_VN", "Tiếng Việt"], ["th_TH", "ไทย"],
    ["ar_SA", "العربية"], ["he_IL", "עברית"], ["hi_IN", "हिन्दी"]
  ];
  var RTL = { ar_SA: 1, he_IL: 1 };
  var KEY = "mctoolbox.site.lang";

  var script = document.currentScript;
  var baseDir = "";
  var langBase = "lang/";
  var NOBOX = 0;
  try {
    var src = (script && script.src) || "";
    baseDir = src.replace(/[^/]*$/, "");
    langBase = (script && script.getAttribute("data-lang-base")) || "lang/";
    if (script && script.getAttribute("data-no-box") !== null) NOBOX = 1;
  } catch (e) {}

  var DICT = {};        // locale -> { 中文键: 译文 }
  var LOADING = {};     // locale -> 正在加载时的回调队列
  var cur = "zh_CN";

  function norm(saved) {
    if (!saved) return null;
    var s = String(saved).replace("-", "_");
    for (var i = 0; i < LOCALES.length; i++) if (LOCALES[i][0] === s) return s;
    var low = String(saved).toLowerCase();
    if (low.indexOf("zh") === 0) return /hant|tw|hk|mo/.test(low) ? "zh_TW" : "zh_CN";
    for (var j = 0; j < LOCALES.length; j++) {
      if (LOCALES[j][0].slice(0, 2) === low.slice(0, 2)) return LOCALES[j][0];
    }
    return null;
  }

  function urlLang() {
    try {
      var q = new URLSearchParams(location.search).get("lang");
      if (q) return norm(String(q).toLowerCase());
    } catch (e) {}
    return null;
  }

  function detect() {
    var fromUrl = urlLang();
    if (fromUrl) return fromUrl;
    var saved = norm(localStorage.getItem(KEY) || localStorage.getItem("mcbox-lang") || "");
    if (saved) return saved;
    var list = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || "en"];
    for (var i = 0; i < list.length; i++) {
      var m = norm(list[i]);
      if (m) return m;
    }
    return "en_US";
  }

  /* 单个词表按需加载；已加载 / 正在加载都直接回调 */
  function ensure(code, cb) {
    if (!code) { cb && cb(); return; }
    if (DICT[code]) { cb && cb(); return; }
    if (LOADING[code]) { LOADING[code].push(cb); return; }
    LOADING[code] = cb ? [cb] : [];
    var s = document.createElement("script");
    s.src = baseDir + langBase + code + "_language.js";
    s.async = true;
    s.onload = s.onerror = function () {
      DICT[code] = (window.MCBE_LANG || {})[code] || {};
      delete NORM[code];
      var q = LOADING[code] || [];
      delete LOADING[code];
      for (var i = 0; i < q.length; i++) { try { q[i] && q[i](); } catch (e) {} }
    };
    document.head.appendChild(s);
  }

  /* 空格/换行差异不该导致查不到：词表按「折叠空白后的键」再建一张索引 */
  var NORM = {};        // locale -> { 折叠空白后的中文键: 译文 }
  function nk(s) { return String(s).replace(/\s+/g, " ").trim(); }
  function normDict(code) {
    if (NORM[code]) return NORM[code];
    var src = DICT[code] || {}, out = {};
    for (var k in src) { if (src[k] !== undefined && src[k] !== "") out[nk(k)] = src[k]; }
    NORM[code] = out;
    return out;
  }

  function t(zh) {
    if (!zh) return zh;
    /* 简体中文是原文语言：词表里没有它的键，也绝不能回退成英文 */
    if (cur === "zh_CN") return zh;
    var d = DICT[cur] || {};
    if (d[zh] !== undefined && d[zh] !== "") return d[zh];
    var k1 = nk(zh), dn = normDict(cur);
    if (dn[k1] !== undefined) return dn[k1];
    var e = DICT["en_US"] || {};
    if (cur !== "en_US") {
      if (e[zh] !== undefined && e[zh] !== "") return e[zh];
      var en = normDict("en_US");
      if (en[k1] !== undefined) return en[k1];
    }
    return zh;
  }

  /* 每个节点只记一次原文，切语言时都从原文出发，避免二次翻译 */
  var ORIG_TEXT = new WeakMap();
  var ORIG_ATTR = new WeakMap();
  var ORIG_FORCED = new WeakMap();

  var SKIP = { SCRIPT: 1, STYLE: 1, CODE: 1, PRE: 1, TEXTAREA: 1, KBD: 1, SAMP: 1 };

  function skipped(p) {
    while (p && p !== document.body) {
      if (SKIP[p.nodeName]) return true;
      if (p.getAttribute && (p.getAttribute("data-i18n-skip") !== null || p.id === "siteLangBox")) return true;
      p = p.parentNode;
    }
    return false;
  }

  /* 整句块：页面里被 <b>/<code> 切碎的句子，在叶子块上按「整句」查一次表，
     命中就把整块换成这一句的译文（纯文本），避免逐片拼接出「半句外语半句原文」。
     没命中就还原原 HTML，交给下面的逐节点逻辑，行为与以前一致。 */
  var BLK_SEL = "p,li,h1,h2,h3,h4,h5,h6,td,th,dt,dd,summary,label,figcaption,blockquote,div,span,strong,em,small";
  var BLK_STOP = "p,li,h1,h2,h3,h4,h5,h6,td,th,dt,dd,summary,label,figcaption,blockquote,div,span,strong,em,small,ul,ol,table,tr,section,article,form,details,pre,a,button,img,svg,input,select,textarea,nav";
  var CJK = /[\u3400-\u9fff]/;
  var ORIG_HTML = new WeakMap();   /* 元素 -> 第一次见到时的 innerHTML */
  var BLK_KEY = new WeakMap();     /* 元素 -> 折叠空白后的整句中文键 */

  function blockPass(root) {
    if (!root || !root.querySelectorAll) return;
    var list = root.querySelectorAll(BLK_SEL);
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      var known = ORIG_HTML.get(el);
      if (known === undefined) {
        if (skipped(el)) continue;
        if (el.getAttribute("data-i18n") !== null) continue;
        if (el.querySelector(BLK_STOP)) continue;
        var txt = el.textContent || "";
        if (txt.length < 6 || !CJK.test(txt)) continue;
        ORIG_HTML.set(el, el.innerHTML);
        BLK_KEY.set(el, nk(txt));
        known = el.innerHTML;
      }
      var key = BLK_KEY.get(el);
      if (!key) continue;
      if (cur === "zh_CN") {
        if (el.innerHTML !== known) el.innerHTML = known;
        continue;
      }
      var out = t(key);
      if (!out || out === key) {
        if (el.innerHTML !== known) el.innerHTML = known;
        continue;
      }
      if (el.textContent !== out) el.textContent = out;
    }
  }

  function translateTree(root) {
    if (!root) return;
    try { blockPass(root); } catch (e) {}
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        return skipped(n.parentNode) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    var n;
    while ((n = walker.nextNode())) {
      var raw = ORIG_TEXT.get(n);
      if (raw === undefined) { raw = n.nodeValue; ORIG_TEXT.set(n, raw); }
      var key = raw.trim();
      var out = t(key);
      var next = (out === key) ? raw : raw.replace(key, out);
      if (n.nodeValue !== next) n.nodeValue = next;
    }
    var list = root.querySelectorAll ? root.querySelectorAll("[placeholder],[title],[aria-label]") : [];
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el.getAttribute("data-i18n-skip") !== null) continue;
      var store = ORIG_ATTR.get(el);
      if (!store) { store = {}; ORIG_ATTR.set(el, store); }
      for (var a = 0; a < 3; a++) {
        var attr = a === 0 ? "placeholder" : (a === 1 ? "title" : "aria-label");
        var v = el.getAttribute(attr);
        if (!v || !v.trim()) continue;
        if (store[attr] === undefined) store[attr] = v;
        var base = store[attr], k2 = base.trim(), o2 = t(k2);
        var nv = (o2 === k2) ? base : base.replace(k2, o2);
        if (v !== nv) el.setAttribute(attr, nv);
      }
    }
    var forced = root.querySelectorAll ? root.querySelectorAll("[data-i18n]") : [];
    for (var k = 0; k < forced.length; k++) {
      var f = forced[k];
      if (skipped(f)) continue;
      var kk = f.getAttribute("data-i18n");
      var val = t(kk);
      /* 词表里没这个键就交给页面自己的 i18n 逻辑，这里不动它 */
      if (val === kk || !val) continue;
      if (f.innerHTML !== val) f.innerHTML = val;
    }
  }

  function apply(locale, cb) {
    cur = norm(locale) || "zh_CN";
    try {
      localStorage.setItem(KEY, cur);
      localStorage.setItem("mcbox-lang", cur);
    } catch (e) {}
    document.documentElement.setAttribute("lang", cur.replace("_", "-"));
    if (RTL[cur]) document.documentElement.setAttribute("dir", "rtl");
    else document.documentElement.removeAttribute("dir");
    ensure("en_US", function () {
      ensure(cur, function () {
        try { translateTree(document.body); } catch (e) {}
        var sel = document.getElementById("siteLangSel");
        if (sel && sel.value !== cur) sel.value = cur;
        cb && cb();
      });
    });
  }

  function box() {
    var host = document.createElement("div");
    host.id = "siteLangBox";
    host.setAttribute("data-i18n-skip", "");
    host.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:2147483000;font:13px/1 -apple-system,system-ui,'Segoe UI',sans-serif";
    var sel = document.createElement("select");
    sel.id = "siteLangSel";
    sel.title = "语言 / Language";
    sel.setAttribute("aria-label", "Language");
    sel.style.cssText = "background:#131a24;color:#dbe9f7;border:1px solid #2a3a4d;border-radius:10px;padding:8px 10px;max-width:150px;box-shadow:0 4px 18px rgba(0,0,0,.45)";
    LOCALES.forEach(function (l) {
      var o = document.createElement("option");
      o.value = l[0];
      o.textContent = l[1];
      sel.appendChild(o);
    });
    sel.value = cur;
    sel.onchange = function () { apply(sel.value); };
    host.appendChild(sel);
    document.body.appendChild(host);
  }

  function boot() {
    cur = detect();
    apply(cur, function () {
      if (!NOBOX && !document.getElementById("siteLangBox")) box();
    });
    /* 动态插入的内容：DOM 变化后再扫一遍（节流） */
    if (window.MutationObserver) {
      var timer = null;
      new MutationObserver(function () {
        if (timer) return;
        timer = setTimeout(function () { timer = null; translateTree(document.body); }, 300);
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  window.SiteLang = {
    locales: LOCALES,
    names: (function () { var m = {}; LOCALES.forEach(function (l) { m[l[0]] = l[1]; }); return m; })(),
    t: t,
    apply: apply,
    current: function () { return cur; },
    ready: boot
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
