/*!
 * MC Toolbox language resolution · 1.2.9.4
 *
 * The single "current language" entry point for the whole app. Why it exists:
 * The UI language setting may hold one of the 33 codes (zh_CN ...) or the literal 'auto' (follow the system).
 * Up to 1.2.9.3.3 every module read localStorage itself and treated 'auto' as an unknown code,
 * falling all the way through to en_US -- Chinese UI with an English update log.
 *
 * Rules (resolved):
 * 1. an explicit one of the 33 codes -> use it
 * 2. "follow system" or never set -> use <html lang> (already resolved from the system language by the main app)
 * 3. otherwise -> navigator.languages / navigator.language
 * 4. none recognised -> zh_CN (this is a Chinese product and should not default to English)
 */
(function (w, d) {
  var LANGS = ['zh_CN', 'zh_TW', 'en_US', 'en_GB', 'ja_JP', 'ko_KR', 'fr_FR', 'de_DE', 'es_ES', 'es_MX',
    'pt_BR', 'pt_PT', 'ru_RU', 'it_IT', 'pl_PL', 'tr_TR', 'nl_NL', 'sv_SE', 'da_DK', 'nb_NO', 'fi_FI',
    'cs_CZ', 'hu_HU', 'ro_RO', 'bg_BG', 'el_GR', 'uk_UA', 'id_ID', 'vi_VN', 'th_TH', 'ar_SA', 'he_IL', 'hi_IN'];

  // 只有语种没有地区的，落到该语种的默认地区 (A bare language falls back to that language's default region)
  var BASE = {
    zh: 'zh_CN', en: 'en_US', pt: 'pt_BR', es: 'es_ES', nb: 'nb_NO', no: 'nb_NO', nn: 'nb_NO',
    da: 'da_DK', sv: 'sv_SE', fi: 'fi_FI', ja: 'ja_JP', ko: 'ko_KR', fr: 'fr_FR', de: 'de_DE',
    ru: 'ru_RU', it: 'it_IT', pl: 'pl_PL', tr: 'tr_TR', nl: 'nl_NL', cs: 'cs_CZ', hu: 'hu_HU',
    ro: 'ro_RO', bg: 'bg_BG', el: 'el_GR', uk: 'uk_UA', id: 'id_ID', vi: 'vi_VN', th: 'th_TH',
    ar: 'ar_SA', he: 'he_IL', hi: 'hi_IN'
  };

  // 常见的浏览器 / 系统写法 (Common browser / system spellings)
  var ALIAS = {
    'zh-hans': 'zh_CN', 'zh-cn': 'zh_CN', 'zh-sg': 'zh_CN', 'zh-my': 'zh_CN',
    'zh-hant': 'zh_TW', 'zh-tw': 'zh_TW', 'zh-hk': 'zh_TW', 'zh-mo': 'zh_TW',
    'en-us': 'en_US', 'en-gb': 'en_GB', 'en-au': 'en_GB', 'en-ca': 'en_US', 'en-nz': 'en_GB',
    'pt-br': 'pt_BR', 'pt-pt': 'pt_PT', 'es-es': 'es_ES', 'es-mx': 'es_MX', 'es-419': 'es_MX',
    'iw': 'he_IL', 'in': 'id_ID', 'nb-no': 'nb_NO', 'no-no': 'nb_NO', 'nn-no': 'nb_NO',
    'ko-kr': 'ko_KR', 'ja-jp': 'ja_JP', 'cs-cz': 'cs_CZ', 'el-gr': 'el_GR', 'uk-ua': 'uk_UA'
  };

  function normalize(v) {
    var s = String(v == null ? '' : v).trim().replace(/_/g, '-').toLowerCase();
    if (!s || s === 'auto' || s === 'system' || s === 'default') return '';
    if (ALIAS[s]) return ALIAS[s];
    if (s === 'zh') return 'zh_CN';
    if (s.indexOf('zh-') === 0) return /hant|tw|hk|mo/.test(s) ? 'zh_TW' : 'zh_CN';
    var code = s.replace(/-/g, '_');
    var i;
    for (i = 0; i < LANGS.length; i++) if (LANGS[i].toLowerCase() === code) return LANGS[i];
    var base = code.split('_')[0];
    if (BASE[base]) return BASE[base];
    for (i = 0; i < LANGS.length; i++) if (LANGS[i].toLowerCase().split('_')[0] === base) return LANGS[i];
    return '';
  }

  function read(k) {
    try { return localStorage.getItem(k) || ''; } catch (e) { return ''; }
  }
  function write(k, v) {
    try { localStorage.setItem(k, v); } catch (e) { }
  }

  // 应用里存的原始设置：33 码 / 'auto' / 空 (The raw setting stored by the app: a 33 code / 'auto' / empty)
  function saved() {
    return read('mcbeLang') || read('mctLang') || '';
  }
  function isAuto() {
    var s = saved();
    return !s || s === 'auto';
  }

  function resolved() {
    var s = saved();
    if (s && s !== 'auto') {
      var c = normalize(s);
      if (c) return c;
    }
    // 跟随系统：系统语言就是 navigator 报的那一串（Android WebView 同样会给系统语言） (Follow system: the system language is whatever navigator reports (the Android WebView reports it too))
    var navs = [];
    try { navs = navigator.languages ? Array.prototype.slice.call(navigator.languages) : []; } catch (e) { navs = []; }
    try { if (navigator.language) navs.push(navigator.language); } catch (e) { }
    try { if (navigator.userLanguage) navs.push(navigator.userLanguage); } catch (e) { }
    for (var i = 0; i < navs.length; i++) {
      var cn = normalize(navs[i]);
      if (cn) return cn;
    }
    // 最后看主程序写在 <html lang> 上的界面语言，再不行才用中文 (Finally look at the UI language the main app wrote into <html lang>, and only then fall back to Chinese)
    var html = '';
    try { html = d.documentElement.getAttribute('lang') || ''; } catch (e) { }
    var ch = normalize(html);
    if (ch) return ch;
    return 'zh_CN';
  }

  // 写设置：'auto' 表示跟随系统，其余必须是合法 33 码 (Write the setting: 'auto' follows the system, anything else must be a valid 33 code)
  function set(v) {
    if (v === 'auto') { write('mcbeLang', 'auto'); write('mctLang', 'auto'); }
    else {
      var c = normalize(v);
      if (!c) return '';
      write('mcbeLang', c);
      write('mctLang', c);
    }
    if (w.MCBE_LANG) { try { w.MCBE_LANG.current = resolved(); } catch (e) { } }
    if (typeof CustomEvent === 'function') {
      try { w.dispatchEvent(new CustomEvent('mctlangchange', { detail: { lang: resolved(), auto: isAuto() } })); } catch (e) { }
    }
    return resolved();
  }

  // 语言变化（主程序切语言会改 <html lang>）时广播，供各模块重建文案 (Broadcast on language change (the main app rewrites <html lang>) so modules can rebuild their copy)
  var lastSeen = null;
  function tick() {
    var now = resolved();
    if (now !== lastSeen) {
      lastSeen = now;
      if (w.MCBE_LANG) { try { w.MCBE_LANG.current = now; } catch (e) { } }
      if (typeof CustomEvent === 'function' && d.documentElement) {
        try { w.dispatchEvent(new CustomEvent('mctlangchange', { detail: { lang: now, auto: isAuto() } })); } catch (e) { }
      }
    }
  }
  try {
    var mo = new MutationObserver(tick);
    mo.observe(d.documentElement, { attributes: true, attributeFilter: ['lang'] });
  } catch (e) { }
  try { w.addEventListener('storage', tick); } catch (e) { }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', tick);
  else setTimeout(tick, 0);

  w.MCT_LANG = {
    LANGS: LANGS,
    normalize: normalize,
    saved: saved,
    isAuto: isAuto,
    resolved: resolved,
    set: set,
    refresh: tick
  };
})(window, document);