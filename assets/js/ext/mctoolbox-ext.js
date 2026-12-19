/* MC工具箱 经典版 · .mctoolbox 扩展运行时 (MC Toolbox classic · .mctoolbox extension runtime)
 * 组成：清单校验 → 包读取（.mctoolbox 即 ZIP）→ Lua 沙箱 → 权限受控 API → 扩展中心界面（* Composition: manifest check -> pack reading (.mctoolbox is a ZIP) -> Lua sandbox -> permission-scoped API -> extension centre UI）
 * 约束：Lua 侧不提供 io / os / require / loadfile / dofile，扩展只能通过 mc.* API 操作（* Constraint: the Lua side has no io / os / require / loadfile / dofile; extensions can only act through the mc.* API）
 *       用户主动交给扩展的包（虚拟存档），不能读写系统文件。（* and only on packs the user hands over (virtual saves); system files are never reachable.）
 */
(function () {
  'use strict';

  var APP_VERSION="1.2.9.7-beta3";
  var DB_NAME = 'mctbox-ext-v1';
  var DB_STORE = 'packages';
  var KV_PREFIX = 'mctbox.kv.';
  var KEY_PREFIX = 'mctbox.key.';
  var MANIFEST_NAME = 'mctoolbox.json';
  var CHECKSUM_NAME = 'checksums.json';

  var PERMISSIONS = {
    'ui.tool': '注册扩展工具按钮',
    'ui.dialog': '弹出表单 / 确认框',
    'i18n': '注册扩展界面文案',
    'storage': '保存扩展自己的设置（不落系统目录）',
    'archive.read': '读取用户交给扩展的包',
    'archive.write': '修改用户交给扩展的包',
    'archive.export': '把修改后的包交回系统保存',
    'net.http': '访问扩展声明过的外部 HTTPS 接口（AI / 翻译 / 网页）'
  };

  var LIMITS = {
    zipBytes: 8 * 1024 * 1024,
    unpackedBytes: 256 * 1024 * 1024,
    entryBytes: 64 * 1024 * 1024,
    entries: 20000,
    iconBytes: 96 * 1024,
    luaMs: 5000,
    kvBytes: 512 * 1024,
    logLines: 120,
    httpBytes: 1024 * 1024,
    httpMs: 15000
  };

  function hostCovered(host, list) {
    host = String(host || '').toLowerCase();
    list = list || [];
    for (var i = 0; i < list.length; i++) {
      var p = String(list[i]).toLowerCase();
      if (p === host) return true;
      if (p.indexOf('*.') === 0) {
        var suffix = p.slice(1);
        if (host.length > suffix.length && host.slice(-suffix.length) === suffix) return true;
      }
    }
    return false;
  }

  function keyFor(extId, name) {
    try { return localStorage.getItem(KEY_PREFIX + extId + '.' + name) || ''; } catch (e) { return ''; }
  }

  function setKeyFor(extId, name, val) {
    try {
      if (val) localStorage.setItem(KEY_PREFIX + extId + '.' + name, val);
      else localStorage.removeItem(KEY_PREFIX + extId + '.' + name);
      return true;
    } catch (e) { return false; }
  }

  /* ---------------- 1. 纯工具函数 ---------------- (---------------- 1. pure helper functions ----------------) */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function fmtSize(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(2) + ' MB';
  }

  function nowIso() {
    return new Date().toISOString().replace('T', ' ').slice(0, 19);
  }

  function semverParts(v) {
    var m = /^(\d+)\.(\d+)\.(\d+)(?:[-+]([0-9A-Za-z.\-]+))?$/.exec(String(v || ''));
    if (!m) return null;
    return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] || '' };
  }

  function semverCompare(a, b) {
    var pa = semverParts(a), pb = semverParts(b);
    if (!pa || !pb) return 0;
    var keys = ['major', 'minor', 'patch'];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (pa[k] !== pb[k]) return pa[k] > pb[k] ? 1 : -1;
    }
    if (pa.pre === pb.pre) return 0;
    if (!pa.pre) return 1;
    if (!pb.pre) return -1;
    return pa.pre > pb.pre ? 1 : -1;
  }

  function b64FromBytes(u8) {
    var out = '';
    for (var i = 0; i < u8.length; i += 32768) {
      out += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
    }
    return btoa(out);
  }

  function bytesFromB64(s) {
    var bin = atob(String(s || '').replace(/[\r\n\s]/g, ''));
    var u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  function sha256Hex(u8) {
    var subtle = (typeof window !== 'undefined' && window.crypto && window.crypto.subtle) ||
      (typeof crypto !== 'undefined' && crypto.subtle) || null;
    if (!subtle || typeof subtle.digest !== 'function') return Promise.resolve('');
    return subtle.digest('SHA-256', u8).then(function (buf) {
      var bytes = new Uint8Array(buf), hex = '';
      for (var i = 0; i < bytes.length; i++) hex += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
      return hex;
    });
  }

  function safePart(s) {
    return String(s || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim();
  }

  /* ---------------- 2. 清单校验 ---------------- (---------------- 2. manifest check ----------------) */

  function safeEntryPath(path) {
    if (typeof path !== 'string' || !path) return '路径为空';
    if (path.length > 260) return '路径过长';
    if (/[\u0000]/.test(path)) return '路径含空字符';
    if (/\\/.test(path)) return '路径含反斜杠';
    if (/^[a-zA-Z]:/.test(path)) return '路径含盘符';
    if (path.charAt(0) === '/') return '路径不能以 / 开头';
    var parts = path.split('/');
    for (var i = 0; i < parts.length; i++) {
      if (parts[i] === '..') return '路径不能包含 ..';
      if (parts[i] === '' && i !== parts.length - 1) return '路径含空目录';
    }
    return '';
  }

  /* ---------------- 2.5 扩展语言包：lang/ 目录 + 33 语言（1.2.9.4 起强制） ---------------- (---------------- 2.5 extension language packs: lang/ plus 33 languages (mandatory since 1.2.9.4) ----------------)
   * 包内必须有一个 lang/ 目录，至少 1 个语言文件（如 lang/zh_CN.json），最多 33 个。（* The pack must contain a lang/ directory with at least 1 language file (such as lang/zh_CN.json) and at most 33.）
   * lang/langs.json 负责「哪个语言用哪个文件」，并声明默认语言。（* lang/langs.json maps each language to its file and declares the default language.）
   * 运行时的语言选择顺序：手动指定 → 跟随系统（含同语族） → 首次随机锁定，之后永不变。（* Runtime language selection order: manual -> follow system (including the same family) -> random on first run, then fixed forever.）
   */

  var LANGS33 = [
    'zh_CN', 'zh_TW', 'en_US', 'en_GB', 'ja_JP', 'ko_KR', 'fr_FR', 'de_DE', 'es_ES', 'es_MX',
    'pt_BR', 'pt_PT', 'ru_RU', 'it_IT', 'pl_PL', 'tr_TR', 'nl_NL', 'sv_SE', 'da_DK', 'nb_NO',
    'fi_FI', 'cs_CZ', 'hu_HU', 'ro_RO', 'bg_BG', 'el_GR', 'uk_UA', 'id_ID', 'vi_VN', 'th_TH',
    'ar_SA', 'he_IL', 'hi_IN'
  ];

  var LANG_LABEL = {
    zh_CN: '简体中文', zh_TW: '繁體中文', en_US: 'English (US)', en_GB: 'English (UK)',
    ja_JP: '日本語', ko_KR: '한국어', fr_FR: 'Français', de_DE: 'Deutsch',
    es_ES: 'Español (ES)', es_MX: 'Español (MX)', pt_BR: 'Português (BR)', pt_PT: 'Português (PT)',
    ru_RU: 'Русский', it_IT: 'Italiano', pl_PL: 'Polski', tr_TR: 'Türkçe',
    nl_NL: 'Nederlands', sv_SE: 'Svenska', da_DK: 'Dansk', nb_NO: 'Norsk bokmål',
    fi_FI: 'Suomi', cs_CZ: 'Čeština', hu_HU: 'Magyar', ro_RO: 'Română',
    bg_BG: 'Български', el_GR: 'Ελληνικά', uk_UA: 'Українська', id_ID: 'Bahasa Indonesia',
    vi_VN: 'Tiếng Việt', th_TH: 'ไทย', ar_SA: 'العربية', he_IL: 'עברית', hi_IN: 'हिन्दी'
  };

  var LANG_DIR = 'lang/';
  var LANG_INDEX = LANG_DIR + 'langs.json';
  var LANG_FILE_BYTES = 128 * 1024;

  // 同语族邻居：系统语言在包里没有时，先试这一层，避免中文用户看到英文 (Family neighbours: when the system language is missing from the pack, try that layer first so Chinese users do not see English)
  var LANG_FAMILY = {
    zh_TW: ['zh_TW', 'zh_CN'], zh_CN: ['zh_CN', 'zh_TW'],
    en_GB: ['en_GB', 'en_US'], en_US: ['en_US', 'en_GB'],
    es_MX: ['es_MX', 'es_ES'], es_ES: ['es_ES', 'es_MX'],
    pt_PT: ['pt_PT', 'pt_BR'], pt_BR: ['pt_BR', 'pt_PT'],
    nb_NO: ['nb_NO', 'da_DK'], da_DK: ['da_DK', 'nb_NO']
  };

  var LANG_BASE = {
    zh: 'zh_CN', en: 'en_US', ja: 'ja_JP', ko: 'ko_KR', fr: 'fr_FR', de: 'de_DE', es: 'es_ES',
    pt: 'pt_BR', ru: 'ru_RU', it: 'it_IT', pl: 'pl_PL', tr: 'tr_TR', nl: 'nl_NL', sv: 'sv_SE',
    da: 'da_DK', nb: 'nb_NO', no: 'nb_NO', fi: 'fi_FI', cs: 'cs_CZ', hu: 'hu_HU', ro: 'ro_RO',
    bg: 'bg_BG', el: 'el_GR', uk: 'uk_UA', id: 'id_ID', in: 'id_ID', vi: 'vi_VN', th: 'th_TH',
    ar: 'ar_SA', he: 'he_IL', iw: 'he_IL', hi: 'hi_IN'
  };

  var LANG_ALIAS = {
    'zh': 'zh_CN', 'zh_cn': 'zh_CN', 'zhcn': 'zh_CN', 'zh_hans': 'zh_CN', 'zh_hans_cn': 'zh_CN', 'zh_sg': 'zh_CN',
    'zh_tw': 'zh_TW', 'zhtw': 'zh_TW', 'zh_hant': 'zh_TW', 'zh_hk': 'zh_TW', 'zh_mo': 'zh_TW',
    'en': 'en_US', 'en_us': 'en_US', 'en_gb': 'en_GB', 'ja': 'ja_JP', 'ko': 'ko_KR',
    'fr': 'fr_FR', 'de': 'de_DE', 'es': 'es_ES', 'pt': 'pt_BR', 'ru': 'ru_RU', 'it': 'it_IT',
    'pl': 'pl_PL', 'tr': 'tr_TR', 'nl': 'nl_NL', 'sv': 'sv_SE', 'da': 'da_DK', 'nb': 'nb_NO',
    'no': 'nb_NO', 'fi': 'fi_FI', 'cs': 'cs_CZ', 'hu': 'hu_HU', 'ro': 'ro_RO', 'bg': 'bg_BG',
    'el': 'el_GR', 'uk': 'uk_UA', 'id': 'id_ID', 'in': 'id_ID', 'vi': 'vi_VN', 'th': 'th_TH',
    'ar': 'ar_SA', 'he': 'he_IL', 'iw': 'he_IL', 'hi': 'hi_IN'
  };

  function normLangCode(x) {
    var s = String(x == null ? '' : x).trim().replace(/-/g, '_').toLowerCase();
    if (!s) return '';
    if (LANG_ALIAS[s]) return LANG_ALIAS[s];
    for (var i = 0; i < LANGS33.length; i++) {
      if (LANGS33[i].toLowerCase() === s) return LANGS33[i];
    }
    var base = s.split('_')[0];
    return LANG_BASE[base] || '';
  }

  function systemLang() {
    // 统一语言解析：设置里的 'auto' 会先被解析成真实语言，避免落到英文 (Unified resolution: 'auto' in settings is resolved to a real language first, so it cannot fall back to English)
    try {
      if (window.MCT_LANG && window.MCT_LANG.resolved) {
        var u = window.MCT_LANG.resolved();
        if (u) return u;
      }
    } catch (e) { }
    var cands = [];
    try { cands.push(localStorage.getItem('mcbeLang')); } catch (e) { }
    try { if (window.MCBE_LANG && window.MCBE_LANG.current) cands.push(window.MCBE_LANG.current); } catch (e) { }
    try { cands.push(document.documentElement.getAttribute('lang')); } catch (e) { }
    try { cands.push(navigator.language); } catch (e) { }
    // 系统语言没被应用翻译覆盖时，再退一步看浏览器语言列表 (When the system language is not covered by the app's translations, fall back again to the browser language list)
    try { (navigator.languages || []).forEach(function (l) { cands.push(l); }); } catch (e) { }
    for (var i = 0; i < cands.length; i++) {
      var c = normLangCode(cands[i]);
      if (c) return c;
    }
    return 'zh_CN';
  }

  function fnv1a(str) {
    var h = 0x811c9dc5;
    str = String(str);
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return h >>> 0;
  }

  // 校验 lang/langs.json；返回 { ok, errors, index } (Validate lang/langs.json; returns { ok, errors, index })
  function validateLangIndex(raw, fileList, manifestId) {
    var errors = [], files = {};
    (fileList || []).forEach(function (p) { files[p] = true; });
    var o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
    if (!o) return { ok: false, errors: ['lang/langs.json 不是 JSON 对象'], index: null };
    if (o.schemaVersion !== 1) errors.push('lang/langs.json 的 schemaVersion 必须是 1');

    var map = {};
    if (o.files != null) {
      if (typeof o.files !== 'object' || Array.isArray(o.files)) errors.push('lang/langs.json 的 files 必须是对象（语言码 → 文件路径）');
      else {
        var keys = Object.keys(o.files);
        if (keys.length > LANGS33.length) errors.push('语言文件最多 ' + LANGS33.length + ' 个');
        keys.forEach(function (k) {
          var code = normLangCode(k);
          if (!code) { errors.push('不支持的语言码：' + esc(k)); return; }
          if (map[code]) { errors.push('语言重复：' + esc(code)); return; }
          var p = String(o.files[k] || '').trim();
          if (!p) { errors.push('语言 ' + esc(code) + ' 的文件路径是空的'); return; }
          var perr = safeEntryPath(p);
          if (perr) { errors.push('语言文件路径不合法（' + p + '）：' + perr); return; }
          if (fileList && !files[p]) { errors.push('语言文件不存在：' + p); return; }
          if (!/^lang\/.+\.json$/i.test(p)) errors.push('语言文件必须放在 lang/ 目录下且以 .json 结尾：' + p);
          map[code] = p;
        });
      }
    }

    // 没写 files 时按 lang/<code>.json 自动发现 (When files is absent, auto-discover lang/<code>.json)
    if (!Object.keys(map).length && fileList) {
      LANGS33.forEach(function (code) {
        var p = LANG_DIR + code + '.json';
        if (files[p]) map[code] = p;
      });
    }

    var codes = Object.keys(map);
    if (!codes.length) errors.push('lang/ 目录里至少要有一个语言文件（例：lang/zh_CN.json），并在 langs.json 的 files 里登记');

    var def = o.default == null ? '' : normLangCode(o.default);
    if (o.default != null && !def) errors.push('default 不是支持的语言码');
    if (!def && codes.length) def = codes.indexOf('zh_CN') >= 0 ? 'zh_CN' : codes[0];
    if (def && codes.length && codes.indexOf(def) < 0) errors.push('default 指向的语言没有对应文件：' + esc(def));

    if (o.id != null && manifestId && String(o.id) !== manifestId) errors.push('langs.json 的 id 与清单不一致');

    return {
      ok: errors.length === 0,
      errors: errors,
      index: errors.length ? null : { schemaVersion: 1, default: def, files: map, codes: codes }
    };
  }

  // 校验单个语言文件；返回 { ok, errors, text } (Validate one language file; returns { ok, errors, text })
  function validateLangFile(raw, code, manifestId) {
    var errors = [];
    var o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
    if (!o) return { ok: false, errors: [code + '：不是 JSON 对象'], text: null };
    if (typeof o.name !== 'string' || !o.name.trim()) errors.push(code + '：缺少 name（扩展显示名）');
    else if (o.name.length > 48) errors.push(code + '：name 超过 48 字');
    if (o.description != null && typeof o.description !== 'string') errors.push(code + '：description 必须是字符串');
    if (o.description && o.description.length > 600) errors.push(code + '：description 超过 600 字');
    if (o.author != null && typeof o.author !== 'string') errors.push(code + '：author 必须是字符串');
    if (manifestId && o.id != null && String(o.id) !== manifestId) errors.push(code + '：id 与清单不一致');
    if (o.tools != null) {
      if (typeof o.tools !== 'object' || Array.isArray(o.tools)) errors.push(code + '：tools 必须是对象');
      else Object.keys(o.tools).forEach(function (k) {
        if (typeof o.tools[k] !== 'string') errors.push(code + '：tools.' + k + ' 必须是字符串');
      });
    }
    if (o.toolDesc != null) {
      if (typeof o.toolDesc !== 'object' || Array.isArray(o.toolDesc)) errors.push(code + '：toolDesc 必须是对象');
      else Object.keys(o.toolDesc).forEach(function (k) {
        if (typeof o.toolDesc[k] !== 'string') errors.push(code + '：toolDesc.' + k + ' 必须是字符串');
      });
    }
    var text = {};
    if (!errors.length) {
      ['name', 'description', 'author'].forEach(function (k) { if (o[k] != null) text[k] = String(o[k]); });
      if (o.tools) {
        Object.keys(o.tools).forEach(function (k) { text['tool.' + k] = String(o.tools[k]); });
      }
      if (o.toolDesc) {
        Object.keys(o.toolDesc).forEach(function (k) { text['toolDesc.' + k] = String(o.toolDesc[k]); });
      }
    }
    return { ok: errors.length === 0, errors: errors, text: text };
  }

  // 读包内 lang/langs.json + 各语言文件 (Read lang/langs.json plus every language file inside the pack)
  function readLangPack(zip, files, manifestId) {
    var idxFile = zip.file(LANG_INDEX);
    if (!idxFile) return Promise.reject(new Error('缺少 lang/langs.json：1.2.9.4 起扩展包必须带 lang/ 目录和语言索引'));

    return idxFile.async('string').then(function (txt) {
      var raw;
      try { raw = JSON.parse(txt.replace(/^\uFEFF/, '')); }
      catch (e) { throw new Error('lang/langs.json 不是合法 JSON：' + e.message); }
      if (idxFile._data && idxFile._data.uncompressedSize > LANG_FILE_BYTES) throw new Error('lang/langs.json 超过 ' + fmtSize(LANG_FILE_BYTES));

      var vr = validateLangIndex(raw, files, manifestId);
      if (!vr.ok) {
        var e1 = new Error('语言索引校验未通过：' + vr.errors.join('；'));
        e1.detail = { errors: vr.errors };
        throw e1;
      }
      var index = vr.index;
      var texts = {}, seq = Promise.resolve(), allErrors = [];

      index.codes.forEach(function (code) {
        seq = seq.then(function () {
          var f = zip.file(index.files[code]);
          if (!f) throw new Error('语言文件不存在：' + index.files[code]);
          if (f._data && f._data.uncompressedSize > LANG_FILE_BYTES) throw new Error(code + '：语言文件超过 ' + fmtSize(LANG_FILE_BYTES));
          return f.async('string').then(function (t) {
            var obj;
            try { obj = JSON.parse(t.replace(/^\uFEFF/, '')); }
            catch (e) { allErrors.push(code + '：不是合法 JSON（' + e.message + '）'); return; }
            var fr = validateLangFile(obj, code, manifestId);
            if (!fr.ok) { allErrors = allErrors.concat(fr.errors); return; }
            texts[code] = fr.text;
          });
        });
      });

      return seq.then(function () {
        if (allErrors.length) {
          var e2 = new Error('语言文件校验未通过：' + allErrors.slice(0, 6).join('；'));
          e2.detail = { errors: allErrors };
          throw e2;
        }
        return { index: index, codes: index.codes.slice(), texts: texts, default: index.default };
      });
    });
  }

  function langPref(extId) {
    try { return localStorage.getItem('mctbox.lang.' + extId) || ''; } catch (e) { return ''; }
  }

  function setLangPref(extId, code) {
    try {
      if (code) localStorage.setItem('mctbox.lang.' + extId, code);
      else localStorage.removeItem('mctbox.lang.' + extId);
      return true;
    } catch (e) { return false; }
  }

  // 决定这个扩展当前用哪种语言：manual → system → family → 首次随机锁定 (Decide the language this extension uses now: manual -> system -> family -> random on first run, then fixed)
  function pickExtLang(rec, want) {
    var pack = rec && rec.lang;
    if (!pack || !pack.codes || !pack.codes.length) return null;
    var codes = pack.codes;

    var pref = langPref(rec.id);
    if (pref && pref !== 'system') {
      var pc = normLangCode(pref);
      if (pc && codes.indexOf(pc) >= 0) return { code: pc, src: 'manual' };
    }

    var sys = normLangCode(want) || systemLang();
    if (codes.indexOf(sys) >= 0) return { code: sys, src: 'system' };
    var fam = LANG_FAMILY[sys] || [];
    for (var i = 0; i < fam.length; i++) {
      if (codes.indexOf(fam[i]) >= 0) return { code: fam[i], src: 'family' };
    }

    var lock = '';
    try { lock = localStorage.getItem('mctbox.langlock.' + rec.id) || ''; } catch (e) { }
    if (lock && codes.indexOf(lock) >= 0) return { code: lock, src: 'locked' };

    // 固定种子的「随机」：同一 id 永远落在同一个语言上，跨版本跨设备一致 (Seeded "random": the same id always lands on the same language, consistent across versions and devices)
    var key = rec.id + '|' + codes.slice().sort().join(',');
    var pick = codes[fnv1a(key) % codes.length];
    try { localStorage.setItem('mctbox.langlock.' + rec.id, pick); } catch (e) { }
    return { code: pick, src: 'locked' };
  }

  function extText(rec, field, fallback) {
    var pk = pickExtLang(rec);
    var base = fallback != null ? fallback : ((rec.manifest && rec.manifest[field]) || '');
    if (!pk || !rec.lang || !rec.lang.texts) return base;
    var t = rec.lang.texts[pk.code] || {};
    var v = t[field];
    return (v == null || v === '') ? base : String(v);
  }

  function extToolTitle(rec, tool) {
    var pk = pickExtLang(rec);
    if (pk && rec.lang && rec.lang.texts) {
      var t = rec.lang.texts[pk.code] || {};
      var v = t['tool.' + tool.id];
      if (v) return v;
    }
    return tool.title;
  }

  // 扩展脚本注册的界面文案：按语言码存，取的时候和扩展语言保持一致（33 语言） (UI copy registered by the extension script: stored per language code and kept in sync with the extension language (33 languages))
  function addI18nTable(store, obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    var aliases = { zh: 'zh_CN', tw: 'zh_TW', en: 'en_US' };
    Object.keys(obj).forEach(function (k) {
      var code = aliases[k] || normLangCode(k);
      var tbl = obj[k];
      if (!code || !tbl || typeof tbl !== 'object' || Array.isArray(tbl)) return;
      var dst = store[code] || (store[code] = {});
      Object.keys(tbl).forEach(function (key) { dst[key] = String(tbl[key]); });
    });
  }

  function i18nLookup(rec, store, key, def) {
    if (!key) return def != null ? def : '';
    var codes = [];
    var pk = pickExtLang(rec);
    if (pk) codes.push(pk.code);
    if (rec && rec.lang && rec.lang.default) codes.push(rec.lang.default);
    codes.push('zh_CN', 'en_US');
    for (var i = 0; i < codes.length; i++) {
      var t = store[codes[i]];
      if (t && t[key] !== undefined && t[key] !== null) return t[key];
    }
    return def != null ? def : key;
  }

  function extToolDesc(rec, tool) {
    var pk = pickExtLang(rec);
    if (pk && rec.lang && rec.lang.texts) {
      var t = rec.lang.texts[pk.code] || {};
      var v = t['toolDesc.' + tool.id];
      if (v) return v;
    }
    return tool.desc || '';
  }

  function validateManifest(raw, fileList) {
    var errors = [], warnings = [], files = {};
    (fileList || []).forEach(function (p) { files[p] = true; });
    var m = raw && typeof raw === 'object' ? raw : null;
    var out = null;

    if (!m) {
      return { ok: false, errors: ['清单内容不是 JSON 对象'], warnings: warnings, manifest: null };
    }
    if (m.schemaVersion !== 1) errors.push('schemaVersion 必须是 1（当前：' + esc(m.schemaVersion) + '）');

    if (typeof m.id !== 'string' || !/^[a-z][a-z0-9_-]{1,31}(\.[a-z][a-z0-9_-]{1,31})+$/.test(m.id) || m.id.length > 64) {
      errors.push('id 必须是小写点分标识（例：com.example.hello），总长不超过 64');
    }
    if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 32) errors.push('name 必填，长度 1–32');
    if (!semverParts(m.version)) errors.push('version 必须是 x.y.z 形式');
    if (typeof m.author !== 'string' || !m.author.trim() || m.author.length > 64) errors.push('author 必填，长度 1–64');
    if (typeof m.description !== 'string' || !m.description.trim() || m.description.length > 512) errors.push('description 必填，长度 1–512');
    if (typeof m.license === 'string' && m.license.length > 64) errors.push('license 过长（≤64）');

    // 入口：1.2.7 起支持 engines（lua / js 可同时存在），entry 作为旧写法继续可用 (Entry: engines (lua / js together) supported since 1.2.7; entry still works as the legacy form)
    var engines = [];
    var entry = typeof m.entry === 'string' ? m.entry : '';
    var pushEngine = function (lang, main, label) {
      var perr = safeEntryPath(main);
      if (perr) { errors.push(label + ' 路径不合法：' + perr); return; }
      if (lang === 'lua' && !/\.lua$/i.test(main)) { errors.push(label + ' 必须是 .lua 文件'); return; }
      if (lang === 'js' && !/\.js$/i.test(main)) { errors.push(label + ' 必须是 .js 文件'); return; }
      if (fileList && !files[main]) { errors.push(label + ' 文件不存在：' + main); return; }
      if (engines.some(function (x) { return x.lang === lang; })) { errors.push('engines 里 ' + lang + ' 重复'); return; }
      engines.push({ lang: lang, main: main });
    };
    if (m.engines != null) {
      if (typeof m.engines !== 'object' || Array.isArray(m.engines)) {
        errors.push('engines 必须是对象，例如 { "lua": "main.lua", "js": "main.js" }');
      } else {
        Object.keys(m.engines).forEach(function (lang) {
          if (lang !== 'lua' && lang !== 'js') { errors.push('engines 里不支持的引擎：' + esc(lang)); return; }
          var main = m.engines[lang];
          if (typeof main !== 'string' || !main) { errors.push('engines.' + lang + ' 必须是非空路径'); return; }
          pushEngine(lang, main, 'engines.' + lang);
        });
      }
    }
    if (!engines.length && entry) pushEngine('lua', entry, 'entry');
    if (!engines.length && m.engines == null && !entry) {
      errors.push('缺少入口：写 entry（Lua）或 engines（{ "lua": …, "js": … }）');
    }
    if (m.engines != null && !engines.length && !errors.length) errors.push('engines 里至少要有一个可用入口');

    // files：可选，声明扩展自己的脚本清单，便于核对包内容 (files: optional list of the extension's own scripts, useful for verifying pack contents)
    var declaredFiles = [];
    if (m.files != null) {
      if (!Array.isArray(m.files)) errors.push('files 必须是数组');
      else {
        m.files.forEach(function (f) {
          if (typeof f !== 'string' || !f) { errors.push('files 里有空路径'); return; }
          var ferr = safeEntryPath(f);
          if (ferr) { errors.push('files 路径不合法（' + f + '）：' + ferr); return; }
          if (fileList && !files[f]) { errors.push('files 里声明的文件不存在：' + f); return; }
          if (declaredFiles.indexOf(f) < 0) declaredFiles.push(f);
        });
        if (declaredFiles.length > 2000) errors.push('files 最多 2000 条');
      }
    }

    var icon = typeof m.icon === 'string' ? m.icon : '';
    if (icon) {
      var ierr = safeEntryPath(icon);
      if (ierr) errors.push('icon 路径不合法：' + ierr);
      else if (!/\.(png|jpg|jpeg|webp)$/i.test(icon)) errors.push('icon 只支持 png / jpg / webp');
      else if (fileList && !files[icon]) errors.push('icon 文件不存在：' + icon);
    }

    if (typeof m.homepage === 'string' && m.homepage && !/^https?:\/\//i.test(m.homepage)) {
      errors.push('homepage 必须以 http:// 或 https:// 开头');
    }

    var perms = [];
    if (m.permissions != null) {
      if (!Array.isArray(m.permissions)) errors.push('permissions 必须是数组');
      else {
        m.permissions.forEach(function (p) {
          if (typeof p !== 'string' || !PERMISSIONS[p]) errors.push('未知权限：' + esc(p));
          else if (perms.indexOf(p) < 0) perms.push(p);
        });
      }
    } else warnings.push('未声明 permissions：扩展只能写日志、弹提示');

    var allowHosts = [];
    if (m.allowHosts != null) {
      if (!Array.isArray(m.allowHosts)) errors.push('allowHosts 必须是数组');
      else {
        m.allowHosts.forEach(function (h) {
          if (typeof h !== 'string' || !/^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(h)) {
            errors.push('allowHosts 里有非法域名：' + esc(h));
          } else if (allowHosts.indexOf(h.toLowerCase()) < 0) allowHosts.push(h.toLowerCase());
        });
        if (allowHosts.length > 20) errors.push('allowHosts 最多 20 个域名');
      }
    }
    if (perms.indexOf('net.http') >= 0 && !allowHosts.length) {
      errors.push('声明 net.http 权限时必须同时声明 allowHosts');
    }

    // 收费服务（AI / 翻译 / 私有站点）必须让用户自己填 API Key，不接受匿名白嫖 (Paid services (AI / translation / private sites) must let users supply their own API key; anonymous free-riding is not accepted)
    var apiKeys = [];
    if (m.apiKeys != null) {
      if (!Array.isArray(m.apiKeys)) errors.push('apiKeys 必须是数组');
      else if (m.apiKeys.length > 8) errors.push('apiKeys 最多 8 个');
      else {
        m.apiKeys.forEach(function (k) {
          if (typeof k === 'string') k = { name: k };
          if (!k || typeof k !== 'object') { errors.push('apiKeys 条目必须是对象'); return; }
          var name = String(k.name || '').toUpperCase();
          if (!/^[A-Z][A-Z0-9_]{0,31}$/.test(name)) { errors.push('apiKeys 名称不合法：' + esc(name)); return; }
          if (apiKeys.some(function (x) { return x.name === name; })) { errors.push('apiKeys 名称重复：' + esc(name)); return; }
          var host = String(k.host || '').toLowerCase();
          if (host && !hostCovered(host, allowHosts)) errors.push('apiKeys 的 host 未在 allowHosts 里声明：' + esc(host));
          var spec = {
            name: name,
            label: typeof k.label === 'string' && k.label ? k.label : name,
            host: host,
            header: typeof k.header === 'string' && k.header ? k.header : 'Authorization',
            prefix: typeof k.prefix === 'string' ? k.prefix : 'Bearer ',
            url: /^https?:\/\//i.test(String(k.url || '')) ? String(k.url) : ''
          };
          apiKeys.push(spec);
        });
        if (apiKeys.length && perms.indexOf('net.http') < 0) errors.push('声明 apiKeys 时必须在 permissions 里加上 net.http');
      }
    }

    if (m.minAppVersion) {
      if (!semverParts(m.minAppVersion)) errors.push('minAppVersion 必须是 x.y.z 形式');
      else if (semverCompare(APP_VERSION, m.minAppVersion) < 0) {
        errors.push('该扩展需要 MC工具箱 ' + esc(m.minAppVersion) + ' 及以上（当前 ' + APP_VERSION + '）');
      }
    }

    // 1.2.9.4 起强制：lang/ 目录 + langs.json + 至少一个语言文件（最多 33 个） (Mandatory since 1.2.9.4: a lang/ directory plus langs.json plus at least one language file (at most 33))
    if (fileList) {
      if (!files[LANG_INDEX]) errors.push('缺少 ' + LANG_INDEX + '：扩展包必须带 lang/ 目录，用它登记每种语言对应哪个文件');
      var langFiles = fileList.filter(function (p) {
        return /^lang\/[^\/]+\.json$/i.test(p) && p.toLowerCase() !== LANG_INDEX.toLowerCase();
      });
      if (!langFiles.length) errors.push('缺少语言文件：lang/ 里至少要有一个 lang/<语言码>.json（例：lang/zh_CN.json），最多 ' + LANGS33.length + ' 个');
      if (langFiles.length > LANGS33.length) errors.push('语言文件最多 ' + LANGS33.length + ' 个（当前 ' + langFiles.length + ' 个）');
      langFiles.forEach(function (p) {
        var code = p.slice(LANG_DIR.length, -5);
        if (!normLangCode(code) || normLangCode(code) !== code) {
          errors.push('语言文件名不是受支持的语言码：' + p);
        }
      });
    }

    if (fileList) {
      if (!files['README.md']) warnings.push('缺少 README.md：建议写明用途与用法');
      if (!files['LICENSE'] && !m.license) warnings.push('缺少许可说明（LICENSE 或 license 字段）');
      if (!files[CHECKSUM_NAME]) warnings.push('缺少 checksums.json：导入时不做完整性校验');
    }

    if (!errors.length) {
      out = {
        schemaVersion: 1,
        id: m.id,
        name: m.name.trim(),
        version: m.version,
        author: m.author.trim(),
        description: m.description.trim(),
        entry: engines.length ? engines[0].main : entry,
        engines: engines,
        files: declaredFiles,
        icon: icon || '',
        permissions: perms,
        allowHosts: allowHosts,
        apiKeys: apiKeys,
        minAppVersion: m.minAppVersion || '',
        homepage: typeof m.homepage === 'string' ? m.homepage : '',
        license: typeof m.license === 'string' ? m.license : ''
      };
    }
    return { ok: errors.length === 0, errors: errors, warnings: warnings, manifest: out };
  }

  /* ---------------- 3. .mctoolbox 读取 ---------------- (---------------- 3. reading .mctoolbox ----------------) */

  function getZipLib() {
    if (typeof window !== 'undefined' && window.JSZip) return window.JSZip;
    if (typeof JSZip !== 'undefined') return JSZip;
    throw new Error('缺少 JSZip（js/ext/jszip.min.js 未加载）');
  }

  function detectType(name) {
    var n = String(name || '').toLowerCase();
    if (/\.mcaddon$/.test(n)) return 'mcaddon';
    if (/\.mcpack$/.test(n)) return 'mcpack';
    if (/\.mctemplate$/.test(n)) return 'mctemplate';
    if (/\.mcworld$/.test(n)) return 'mcworld';
    if (/\.mcstructure$/.test(n)) return 'mcstructure';
    if (/\.mctoolbox$/.test(n)) return 'mctoolbox';
    if (/\.zip$/.test(n)) return 'zip';
    return 'file';
  }

  function readPackage(input, fileName) {
    var Zip = getZipLib();
    var bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (!bytes.length) return Promise.reject(new Error('文件为空'));
    if (bytes.length > LIMITS.zipBytes) {
      return Promise.reject(new Error('扩展包超过 ' + fmtSize(LIMITS.zipBytes) + ' 上限'));
    }
    if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
      return Promise.reject(new Error('不是有效的 .mctoolbox：扩展包必须是 ZIP（把 .zip 直接改后缀即可）'));
    }

    return Zip.loadAsync(bytes).then(function (zip) {
      var files = [], dirs = [], unpacked = 0, entryCount = 0, pathErrors = [];

      zip.forEach(function (path, entry) {
        entryCount++;
        var perr = safeEntryPath(path);
        if (perr) pathErrors.push(path + '（' + perr + '）');
        if (entry.dir) { dirs.push(path.replace(/\/$/, '')); return; }
        var size = (entry._data && entry._data.uncompressedSize) || 0;
        unpacked += size;
        files.push(path);
      });

      if (entryCount > LIMITS.entries) throw new Error('条目过多（上限 ' + LIMITS.entries + '）');
      if (unpacked > LIMITS.unpackedBytes) throw new Error('解压后超过 ' + fmtSize(LIMITS.unpackedBytes) + ' 上限');
      if (pathErrors.length) throw new Error('包含不安全路径：' + pathErrors.slice(0, 3).join('；'));

      var mf = zip.file(MANIFEST_NAME);
      if (!mf) throw new Error('缺少清单文件 ' + MANIFEST_NAME + '，无法识别为 .mctoolbox');

      return mf.async('string').then(function (text) {
        var raw;
        try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); }
        catch (e) { throw new Error('清单不是合法 JSON：' + e.message); }

        var result = validateManifest(raw, files);
        if (!result.ok) {
          var err = new Error('清单校验未通过：' + result.errors.join('；'));
          err.detail = result;
          throw err;
        }
        var manifest = result.manifest;

        var chain = Promise.resolve();
        if (manifest.icon) {
          chain = chain.then(function () {
            return zip.file(manifest.icon).async('uint8array').then(function (u8) {
              if (u8.length > LIMITS.iconBytes) throw new Error('图标超过 ' + fmtSize(LIMITS.iconBytes));
              var mime = /\.png$/i.test(manifest.icon) ? 'image/png'
                : /\.webp$/i.test(manifest.icon) ? 'image/webp' : 'image/jpeg';
              result.iconDataUrl = 'data:' + mime + ';base64,' + b64FromBytes(u8);
            });
          });
        }

        var checksums = null;
        var csFile = zip.file(CHECKSUM_NAME);
        if (csFile) {
          chain = chain.then(function () {
            return csFile.async('string').then(function (txt) {
              var obj = JSON.parse(txt.replace(/^\uFEFF/, ''));
              var algo = obj.algo || 'sha256';
              var map = obj.files || obj;
              if (algo !== 'sha256') throw new Error('checksums.json 只支持 sha256');
              checksums = map;
              var keys = Object.keys(map);
              var seq = Promise.resolve();
              keys.forEach(function (p) {
                seq = seq.then(function () {
                  var f = zip.file(p);
                  if (!f) throw new Error('校验清单里的文件不存在：' + p);
                  return f.async('uint8array').then(function (u8) {
                    return sha256Hex(u8).then(function (hex) {
                      if (!hex) return;
                      if (String(map[p]).toLowerCase() !== hex) throw new Error('文件校验不一致：' + p);
                    });
                  });
                });
              });
              return seq;
            });
          });
        }

        var langPack = null;
        chain = chain.then(function () {
          return readLangPack(zip, files, manifest.id).then(function (lp) { langPack = lp; });
        });

        return chain.then(function () {
          return {
            manifest: manifest,
            result: result,
            files: files,
            dirs: dirs,
            unpacked: unpacked,
            bytes: bytes,
            zip: zip,
            checksums: checksums,
            lang: langPack
          };
        });
      });
    });
  }

  /* ---------------- 4. IndexedDB ---------------- */

  function openDb() {
    return new Promise(function (resolve, reject) {
      var idb = window.indexedDB;
      if (!idb) return reject(new Error('当前环境不支持 IndexedDB，无法保存扩展'));
      var req = idb.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IndexedDB 打开失败')); };
    });
  }

  function dbGet(id) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(DB_STORE, 'readonly');
        var r = tx.objectStore(DB_STORE).get(id);
        r.onsuccess = function () { res(r.result || null); };
        r.onerror = function () { rej(r.error); };
      });
    });
  }

  function dbPut(rec) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(rec);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { rej(tx.error); };
      });
    });
  }

  function dbDel(id) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).delete(id);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { rej(tx.error); };
      });
    });
  }

  function dbList() {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(DB_STORE, 'readonly');
        var r = tx.objectStore(DB_STORE).getAll();
        r.onsuccess = function () { res(r.result || []); };
        r.onerror = function () { rej(r.error); };
      });
    });
  }

  /* ---------------- 5. 虚拟存档（扩展唯一能碰的"文件"） ---------------- (---------------- 5. virtual saves (the only "files" an extension may touch) ----------------) */

  function Archive(name, files) {
    this.name = name;
    this.type = detectType(name);
    this.files = files; // Map<string, Uint8Array>
    this.mapManifest = null;
  }

  Archive.prototype.limit = function () {
    var total = 0, count = 0;
    this.files.forEach(function (v) { total += v.length; count++; });
    if (count > LIMITS.entries) throw new Error('条目过多');
    if (total > LIMITS.unpackedBytes) throw new Error('解压后超过上限');
  };

  Archive.prototype.list = function () {
    var out = [];
    this.files.forEach(function (v, k) {
      out.push({ path: k, size: v.length, dir: false });
    });
    return out;
  };

  Archive.prototype.read = function (path) {
    var f = this.files.get(path);
    if (!f) throw new Error('扩展存档里没有这个文件：' + path);
    return f;
  };

  Archive.prototype.write = function (path, bytes) {
    if (safeEntryPath(path)) throw new Error('路径不合法：' + path);
    if (!bytes || !bytes.length) { this.files.set(path, new Uint8Array(0)); return; }
    if (bytes.length > LIMITS.entryBytes) throw new Error('单个文件超过 ' + fmtSize(LIMITS.entryBytes));
    this.files.set(path, new Uint8Array(bytes));
    this.limit();
  };

  Archive.prototype.remove = function (path) {
    this.files.delete(path);
  };

  Archive.prototype.exists = function (path) {
    return this.files.has(path);
  };

  Archive.prototype.packManifest = function () {
    if (this.mapManifest) return this.mapManifest;
    var txt = this.files.get('manifest.json');
    if (!txt) return null;
    try { this.mapManifest = JSON.parse(new TextDecoder('utf-8').decode(txt)); } catch (e) { return null; }
    return this.mapManifest;
  };

  Archive.prototype.exportBytes = function () {
    var Zip = getZipLib();
    var zip = new Zip();
    var self = this;
    this.files.forEach(function (v, k) { zip.file(k, v, { createFolders: false }); });
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } })
      .then(function (u8) { return u8; });
  };

  function saveBytes(name, u8) {
    var safe = safePart(name) || 'MC工具箱导出.bin';
    if (typeof window !== 'undefined' && window.AndroidBridge && window.AndroidBridge.saveBinary) {
      var r = window.AndroidBridge.saveBinary(safe, b64FromBytes(u8));
      return Promise.resolve(String(r) === 'ok' || r === true);
    }
    if (typeof window !== 'undefined' && window.McDesktop && window.McDesktop.saveBinary) {
      return Promise.resolve(window.McDesktop.saveBinary(safe, b64FromBytes(u8))).then(function (r) {
        return !!(r && r.ok);
      });
    }
    var blob = new Blob([u8], { type: 'application/octet-stream' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = safe; a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 20000);
    return Promise.resolve(true);
  }

  /* ---------------- 6. Lua 宿主 ---------------- (---------------- 6. Lua host ----------------) */

  function LuaHost(rec, hooks) {
    var F = typeof window !== 'undefined' ? window.fengari : null;
    if (!F) throw new Error('Lua 引擎未加载（js/ext/fengari-web.js）');
    this.F = F;
    this.rec = rec;
    this.hooks = hooks || {};
    this.lua = F.lua;
    this.lauxlib = F.lauxlib;
    this.lualib = F.lualib;
    this.interop = F.interop;
    this.S = F.to_luastring;
    this.tools = [];
    this.i18n = {};
    this.archive = null;
    this.closed = false;
    this.deadline = 0;
    this.L = this.lauxlib.luaL_newstate();
    this.openLibs();
    this.installApi();
    var self = this;
    this.hook = function (L) {
      if (Date.now() > self.deadline) {
        self.lua.lua_pushstring(L, self.S('脚本执行超时（超过 ' + Math.round(LIMITS.luaMs / 1000) + ' 秒），已中断'));
        return self.lua.lua_error(L);
      }
      return 0;
    };
  }

  LuaHost.prototype.openLibs = function () {
    var lua = this.lua, libs = this.lualib;
    var list = [
      ['_G', libs.luaopen_base],
      ['table', libs.luaopen_table],
      ['string', libs.luaopen_string],
      ['math', libs.luaopen_math],
      ['utf8', libs.luaopen_utf8],
      ['coroutine', libs.luaopen_coroutine]
    ];
    for (var i = 0; i < list.length; i++) {
      this.lauxlib.luaL_requiref(this.L, this.S(list[i][0]), list[i][1], 1);
      lua.lua_pop(this.L, 1);
    }
    var denied = ['dofile', 'loadfile', 'loadstring', 'require', 'module', 'io', 'os', 'debug', 'package', 'print'];
    for (var j = 0; j < denied.length; j++) {
      lua.lua_pushnil(this.L);
      lua.lua_setglobal(this.L, this.S(denied[j]));
    }
  };

  LuaHost.prototype.abs = function (i) {
    return i < 0 ? this.lua.lua_gettop(this.L) + i + 1 : i;
  };

  LuaHost.prototype.type = function (i) {
    return this.lua.lua_type(this.L, i);
  };

  LuaHost.prototype.isTable = function (i) {
    return this.type(i) === this.lua.LUA_TTABLE;
  };

  LuaHost.prototype.str = function (i) {
    var v = this.lua.lua_tostring(this.L, i);
    return v == null ? null : this.F.to_jsstring(v);
  };

  LuaHost.prototype.num = function (i) {
    return this.lua.lua_tonumber(this.L, i);
  };

  LuaHost.prototype.bool = function (i) {
    return this.lua.lua_toboolean(this.L, i);
  };

  LuaHost.prototype.getField = function (tIdx, key) {
    this.lua.lua_getfield(this.L, this.abs(tIdx), this.S(key));
    return this.abs(-1);
  };

  LuaHost.prototype.optStr = function (tIdx, key, def) {
    var idx = this.getField(tIdx, key);
    var v = def;
    if (this.type(idx) === this.lua.LUA_TSTRING) v = this.str(idx);
    else if (this.type(idx) === this.lua.LUA_TNUMBER) v = String(this.num(idx));
    this.lua.lua_pop(this.L, 1);
    return v;
  };

  LuaHost.prototype.optNum = function (tIdx, key, def) {
    var idx = this.getField(tIdx, key);
    var v = def;
    if (this.type(idx) === this.lua.LUA_TNUMBER) v = this.num(idx);
    this.lua.lua_pop(this.L, 1);
    return v;
  };

  LuaHost.prototype.optBool = function (tIdx, key, def) {
    var idx = this.getField(tIdx, key);
    var v = def;
    if (this.type(idx) === this.lua.LUA_TBOOLEAN) v = this.bool(idx);
    this.lua.lua_pop(this.L, 1);
    return v;
  };

  LuaHost.prototype.optFn = function (tIdx, key) {
    var idx = this.getField(tIdx, key);
    var ref = null;
    if (this.type(idx) === this.lua.LUA_TFUNCTION) {
      ref = this.lauxlib.luaL_ref(this.L, this.lua.LUA_REGISTRYINDEX);
    } else {
      this.lua.lua_pop(this.L, 1);
    }
    return ref;
  };

  LuaHost.prototype.luaValueToJs = function (i) {
    var lua = this.lua, t = this.type(i);
    if (t === this.lua.LUA_TNIL || t === this.lua.LUA_TNONE) return null;
    if (t === this.lua.LUA_TBOOLEAN) return this.bool(i);
    if (t === this.lua.LUA_TNUMBER) return this.num(i);
    if (t === this.lua.LUA_TSTRING) return this.str(i);
    if (t === this.lua.LUA_TTABLE) {
      var L = this.L, ai = this.abs(i), obj = {}, numeric = [], allNum = true, n = 0;
      var minK = Infinity, maxK = -Infinity;
      lua.lua_pushnil(L);
      while (lua.lua_next(L, ai) !== 0) {
        var kt = lua.lua_type(L, -2), k;
        if (kt === this.lua.LUA_TSTRING) {
          k = this.str(-2); allNum = false;
        } else if (kt === this.lua.LUA_TNUMBER) {
          k = this.num(-2);
          numeric.push(k);
          if (k < minK) minK = k;
          if (k > maxK) maxK = k;
        } else { allNum = false; k = '?'; }
        obj[k] = this.luaValueToJs(-1);
        lua.lua_pop(L, 1);
        n++;
        if (n > 20000) { lua.lua_pop(L, 1); throw new Error('表过大'); }
      }
      // fengari 的散列部分不保证按 1..n 顺序遍历，这里按最小/最大键判断是不是数组 (fengari's hashing part does not guarantee 1..n order, so the smallest/largest keys decide whether it is an array)
      if (allNum && n > 0 && minK === 1 && maxK === n) {
        var arr = [];
        for (var q = 1; q <= n; q++) arr.push(obj[q]);
        return arr;
      }
      return obj;
    }
    this.lua.lua_pop(this.L, 1);
    return null;
  };

  LuaHost.prototype.pushTableObject = function (v, depth) {
    var lua = this.lua, L = this.L, self = this;
    depth = depth || 0;
    if (depth > 12) throw new Error('数据嵌套过深');
    if (Array.isArray(v)) {
      lua.lua_createtable(L, v.length, 0);
      for (var i = 0; i < v.length; i++) {
        lua.lua_pushnumber(L, i + 1);
        self.pushValue2(v[i], depth + 1);
        lua.lua_settable(L, -3);
      }
      return;
    }
    var keys = Object.keys(v);
    lua.lua_createtable(L, 0, keys.length);
    keys.forEach(function (k) {
      lua.lua_pushstring(L, self.S(k));
      self.pushValue2(v[k], depth + 1);
      lua.lua_settable(L, -3);
    });
  };

  LuaHost.prototype.pushValue2 = function (v, depth) {
    var lua = this.lua, L = this.L;
    if (v === null || v === undefined) { lua.lua_pushnil(L); return; }
    var t = typeof v;
    if (t === 'boolean') { lua.lua_pushboolean(L, v); return; }
    if (t === 'number') { lua.lua_pushnumber(L, v); return; }
    if (t === 'string') { lua.lua_pushstring(L, this.S(v)); return; }
    if (t === 'object') { this.pushTableObject(v, (depth || 0) + 1); return; }
    lua.lua_pushnil(L);
  };

  LuaHost.prototype.setFn = function (tblIdx, name, fn) {
    var lua = this.lua, L = this.L;
    lua.lua_pushcfunction(L, fn);
    lua.lua_setfield(L, this.abs(tblIdx), this.S(name));
  };

  LuaHost.prototype.setVal = function (tblIdx, name, v) {
    this.pushValue2(v);
    this.lua.lua_setfield(this.L, this.abs(tblIdx), this.S(name));
  };

  LuaHost.prototype.fail = function (msg) {
    this.lua.lua_pushstring(this.L, this.S(msg));
    return this.lua.lua_error(this.L);
  };

  LuaHost.prototype.hasPerm = function (p) {
    return (this.rec.manifest.permissions || []).indexOf(p) >= 0;
  };

  LuaHost.prototype.need = function (p) {
    if (!this.hasPerm(p)) {
      return this.fail('权限不足：扩展需要在 mctoolbox.json 的 permissions 里声明 "' + p + '"');
    }
    return null;
  };

  LuaHost.prototype.log = function (text) {
    if (this.hooks.log) this.hooks.log(this.rec.id, String(text).slice(0, 4000));
  };

  LuaHost.prototype.toast = function (text) {
    if (this.hooks.toast) this.hooks.toast(String(text).slice(0, 400));
  };

  LuaHost.prototype.beginCall = function () {
    this.deadline = Date.now() + LIMITS.luaMs;
    this.lua.lua_sethook(this.L, this.hook, this.lua.LUA_MASKCOUNT, 300);
  };

  LuaHost.prototype.endCall = function () {
    this.lua.lua_sethook(this.L, null, 0, 0);
  };

  LuaHost.prototype.errText = function () {
    try { return String(this.luaValueToJs(-1)); } catch (e) { return 'Lua 运行时错误'; }
  };

  LuaHost.prototype.runSource = function (src, chunkName) {
    var lua = this.lua, lauxlib = this.lauxlib;
    lua.lua_settop(this.L, 0);
    var buf = this.S(src);
    var st = lauxlib.luaL_loadbuffer(this.L, buf, buf.length, this.S(chunkName || '@main.lua'));
    if (st !== 0) {
      var perr = this.errText();
      lua.lua_settop(this.L, 0);
      throw new Error('脚本语法错误：' + perr);
    }
    this.beginCall();
    var r = lua.lua_pcall(this.L, 0, 0, 0);
    this.endCall();
    if (r !== 0) {
      var msg = this.errText();
      lua.lua_settop(this.L, 0);
      throw new Error(msg);
    }
    lua.lua_settop(this.L, 0);
  };

  LuaHost.prototype.callRef = function (ref, arg) {
    var lua = this.lua, base = lua.lua_gettop(this.L);
    lua.lua_rawgeti(this.L, lua.LUA_REGISTRYINDEX, ref);
    var nargs = 0;
    if (arg !== undefined) { this.pushValue2(arg); nargs = 1; }
    this.beginCall();
    var r = lua.lua_pcall(this.L, nargs, 0, 0);
    this.endCall();
    if (r !== 0) {
      var msg = this.errText();
      lua.lua_settop(this.L, base);
      throw new Error(msg);
    }
    lua.lua_settop(this.L, base);
  };

  LuaHost.prototype.close = function () {
    if (this.closed) return;
    this.closed = true;
    try { this.lauxlib.lua_close(this.L); } catch (e) { }
  };

  LuaHost.prototype.installApi = function () {
    var lua = this.lua, L = this.L, self = this;

    lua.lua_createtable(L, 0, 10);
    var mc = lua.lua_gettop(L);

    // --- 基础 --- (--- basics ---)
    this.setFn(mc, 'version', function () { lua.lua_pushstring(L, self.S(APP_VERSION)); return 1; });

    this.setFn(mc, 'log', function () {
      var n = lua.lua_gettop(L), parts = [];
      for (var i = 1; i <= n; i++) {
        var v = self.luaValueToJs(i);
        parts.push(typeof v === 'string' ? v : JSON.stringify(v));
      }
      self.log(parts.join('\t'));
      return 0;
    });

    this.setFn(mc, 'toast', function () {
      var txt = self.str(1);
      if (txt) self.toast(txt);
      return 0;
    });

    // --- json ---
    lua.lua_createtable(L, 0, 2);
    var jsonIdx = lua.lua_gettop(L);
    this.setFn(jsonIdx, 'encode', function () {
      var v = self.luaValueToJs(1);
      lua.lua_pushstring(L, self.S(JSON.stringify(v)));
      return 1;
    });
    this.setFn(jsonIdx, 'decode', function () {
      var s = self.str(1);
      try {
        self.pushValue2(JSON.parse(s));
      } catch (e) {
        return self.fail('JSON 解析失败：' + e.message);
      }
      return 1;
    });
    lua.lua_setfield(L, mc, this.S('json'));

    // --- i18n ---
    lua.lua_createtable(L, 0, 2);
    var i18nIdx = lua.lua_gettop(L);
    this.setFn(i18nIdx, 'add', function () {
      if (self.need('i18n')) return 0;
      addI18nTable(self.i18n, self.luaValueToJs(1));
      addI18nTable(self.i18n, self.luaValueToJs(2));
      return 0;
    });
    this.setFn(i18nIdx, 't', function () {
      var key = self.str(1);
      var v = i18nLookup(self.rec, self.i18n, key, self.str(2));
      lua.lua_pushstring(L, self.S(v || key || ''));
      return 1;
    });
    lua.lua_setfield(L, mc, this.S('i18n'));

    // --- store ---
    lua.lua_createtable(L, 0, 4);
    var storeIdx = lua.lua_gettop(L);
    var kvKey = function (k) { return KV_PREFIX + self.rec.id + '.' + k; };
    this.setFn(storeIdx, 'get', function () {
      if (self.need('storage')) return 0;
      var k = self.str(1);
      if (!k) { lua.lua_pushnil(L); return 1; }
      var v = null;
      try { v = localStorage.getItem(kvKey(k)); } catch (e) { }
      if (v === null) lua.lua_pushnil(L);
      else lua.lua_pushstring(L, self.S(v));
      return 1;
    });
    this.setFn(storeIdx, 'set', function () {
      if (self.need('storage')) return 0;
      var k = self.str(1), v = self.luaValueToJs(2);
      if (!k) return self.fail('mc.store.set 需要键名');
      var s = typeof v === 'string' ? v : JSON.stringify(v);
      try {
        var total = 0;
        for (var i = 0; i < localStorage.length; i++) {
          var key = localStorage.key(i);
          if (key && key.indexOf(KV_PREFIX + self.rec.id + '.') === 0) total += (localStorage.getItem(key) || '').length;
        }
        if (total + s.length > LIMITS.kvBytes) return self.fail('扩展设置超过 ' + fmtSize(LIMITS.kvBytes) + ' 上限');
        localStorage.setItem(kvKey(k), s);
      } catch (e) { return self.fail('保存设置失败：' + e.message); }
      return 0;
    });
    this.setFn(storeIdx, 'remove', function () {
      if (self.need('storage')) return 0;
      var k = self.str(1);
      if (k) { try { localStorage.removeItem(kvKey(k)); } catch (e) { } }
      return 0;
    });
    this.setFn(storeIdx, 'keys', function () {
      if (self.need('storage')) return 0;
      var out = [];
      try {
        for (var i = 0; i < localStorage.length; i++) {
          var key = localStorage.key(i);
          if (key && key.indexOf(KV_PREFIX + self.rec.id + '.') === 0) out.push(key.slice((KV_PREFIX + self.rec.id + '.').length));
        }
      } catch (e) { }
      self.pushValue2(out);
      return 1;
    });
    lua.lua_setfield(L, mc, this.S('store'));

    // --- ui ---
    lua.lua_createtable(L, 0, 4);
    var uiIdx = lua.lua_gettop(L);
    this.setFn(uiIdx, 'toast', function () {
      var txt = self.str(1);
      if (txt) self.toast(txt);
      return 0;
    });
    this.setFn(uiIdx, 'registerTool', function () {
      if (self.need('ui.tool')) return 0;
      var t = self.abs(1);
      if (!self.isTable(t)) return self.fail('mc.ui.registerTool 需要一个选项表');
      var id = self.optStr(t, 'id', '');
      var title = self.optStr(t, 'title', '');
      var desc = self.optStr(t, 'desc', '');
      var ref = self.optFn(t, 'run');
      if (!id || !/^[a-z0-9][a-z0-9_-]{1,31}$/.test(id)) return self.fail('工具 id 必须是 2–32 位小写字母/数字/下划线');
      if (!title) return self.fail('工具 title 不能为空');
      if (ref === null) return self.fail('工具 run 必须是 Lua 函数');
      var exist = self.tools.filter(function (x) { return x.id === id; })[0];
      if (exist) { exist.title = title; exist.desc = desc; exist.ref = ref; }
      else self.tools.push({ id: id, title: title, desc: desc, ref: ref });
      if (self.hooks.change) self.hooks.change();
      return 0;
    });
    this.setFn(uiIdx, 'dialog', function () {
      if (self.need('ui.dialog')) return 0;
      var t = self.abs(1);
      if (!self.isTable(t)) return self.fail('mc.ui.dialog 需要一个选项表');
      var title = self.optStr(t, 'title', '扩展对话框');
      var text = self.optStr(t, 'text', '');
      var submitRef = self.optFn(t, 'submit');
      var fields = self.luaValueToJs(self.getField(t, 'fields'));
      lua.lua_pop(L, 1);
      if (!Array.isArray(fields)) fields = [];
      if (self.hooks.dialog) {
        self.hooks.dialog({ title: title, text: text, fields: fields }).then(function (values) {
          if (!values) return;
          if (submitRef !== null) {
            try { self.callRef(submitRef, values); }
            catch (e) { self.log('对话框回调出错：' + e.message); }
          }
        });
      }
      return 0;
    });
    this.setFn(uiIdx, 'confirm', function () {
      if (self.need('ui.dialog')) return 0;
      var t = self.abs(1);
      if (!self.isTable(t)) return self.fail('mc.ui.confirm 需要一个选项表');
      var text = self.optStr(t, 'text', '确定继续吗？');
      var title = self.optStr(t, 'title', '请确认');
      var cbRef = self.optFn(t, 'callback');
      if (self.hooks.confirm) {
        self.hooks.confirm({ title: title, text: text }).then(function (ok) {
          if (cbRef !== null) {
            try { self.callRef(cbRef, !!ok); }
            catch (e) { self.log('确认回调出错：' + e.message); }
          }
        });
      }
      return 0;
    });
    lua.lua_setfield(L, mc, this.S('ui'));

    // --- keys ---
    lua.lua_createtable(L, 0, 2);
    var keysIdx = lua.lua_gettop(L);
    this.setFn(keysIdx, 'get', function () {
      var n = String(self.abs(1) || '').toUpperCase();
      var v = keyFor(self.rec.id, n);
      if (!v) return 0;
      lua.lua_pushstring(L, self.S(v));
      return 1;
    });
    this.setFn(keysIdx, 'has', function () {
      var n = String(self.abs(1) || '').toUpperCase();
      lua.lua_pushboolean(L, keyFor(self.rec.id, n) ? 1 : 0);
      return 1;
    });
    lua.lua_setfield(L, mc, this.S('keys'));

    // --- http ---
    lua.lua_createtable(L, 0, 3);
    var httpIdx = lua.lua_gettop(L);

    var hostAllowed = function (host) {
      host = String(host || '').toLowerCase();
      var list = self.rec.manifest.allowHosts || [];
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        if (p === host) return true;
        if (p.indexOf('*.') === 0) {
          var suffix = p.slice(1);
          if (host.length > suffix.length && host.slice(-suffix.length) === suffix) return true;
        }
      }
      return false;
    };

    var releaseRef = function (ref) {
      try { self.lauxlib.luaL_unref(L, lua.LUA_REGISTRYINDEX, ref); } catch (e) { }
    };

    var httpFinish = function (cbRef, res) {
      if (self.closed) { releaseRef(cbRef); return; }
      var base = lua.lua_gettop(L);
      try {
        lua.lua_rawgeti(L, lua.LUA_REGISTRYINDEX, cbRef);
        self.pushValue2(res);
        self.beginCall();
        var r = lua.lua_pcall(L, 1, 0, 0);
        self.endCall();
        if (r !== 0) self.log('http 回调出错：' + self.errText());
      } catch (e) {
        self.log('http 回调异常：' + e.message);
      }
      lua.lua_settop(L, base);
      releaseRef(cbRef);
    };

    var httpRequest = function (method, url, headers, body, timeout, cbRef) {
      var done = false;
      var finish = function (res) {
        if (done) return;
        done = true;
        httpFinish(cbRef, res);
      };
      var fail = function (msg) { finish({ ok: false, error: String(msg) }); };
      var u;
      try { u = new URL(url); } catch (e) { return fail('URL 不合法：' + url); }
      if (u.protocol !== 'https:') return fail('只允许 https:// 接口');
      if (!hostAllowed(u.hostname)) return fail('域名未在 allowHosts 里声明：' + u.hostname);
      var specs = self.rec.manifest.apiKeys || [];
      var spec = null;
      for (var ki = 0; ki < specs.length; ki++) {
        var sp = specs[ki];
        if (sp.host ? (sp.host === u.hostname.toLowerCase()) : true) { spec = sp; break; }
      }
      var keyVal = '';
      if (spec) {
        keyVal = keyFor(self.rec.id, spec.name);
        if (!keyVal) return fail('该接口需要 API Key（' + spec.label + '），请先在扩展详情里填写');
        var hk = String(spec.header || 'Authorization').toLowerCase();
        var has = Object.keys(headers || {}).some(function (k) { return String(k).toLowerCase() === hk; });
        if (!has) headers[spec.header || 'Authorization'] = String(spec.prefix || '') + keyVal;
      }
      if (typeof fetch !== 'function') return fail('当前环境不支持网络请求');

      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (ctrl) { try { ctrl.abort(); } catch (e) { } }
        fail('请求超时（' + timeout + ' ms）');
      }, timeout);

      var t0 = Date.now();
      var req = { method: method, headers: headers || {}, redirect: 'follow' };
      if (ctrl) req.signal = ctrl.signal;
      if (body && method !== 'GET' && method !== 'HEAD') req.body = body;
      self.log('http ' + method + ' ' + u.href);

      fetch(u.href, req).then(function (res) {
        clearTimeout(timer);
        var finalUrl = u;
        try { if (res.url) finalUrl = new URL(res.url); } catch (e) { }
        if (!hostAllowed(finalUrl.hostname)) throw new Error('重定向到了未声明的域名：' + finalUrl.hostname);
        var len = Number(res.headers.get('content-length') || 0);
        if (len && len > LIMITS.httpBytes) throw new Error('响应超过 ' + fmtSize(LIMITS.httpBytes));
        var hdrs = {};
        res.headers.forEach(function (v, k) { hdrs[k] = v; });
        return res.text().then(function (text) {
          if (text.length > LIMITS.httpBytes) throw new Error('响应超过 ' + fmtSize(LIMITS.httpBytes));
          var json = null;
          try { json = JSON.parse(text); } catch (e) { }
          finish({
            ok: !!res.ok, status: res.status, statusText: res.statusText,
            url: finalUrl.href, headers: hdrs, body: text, json: json,
            ms: Date.now() - t0
          });
        });
      }).catch(function (e) {
        clearTimeout(timer);
        fail((e && e.message) || '请求失败');
      });
    };

    var readCb = function (i) {
      if (lua.lua_type(L, i) !== lua.LUA_TFUNCTION) return null;
      lua.lua_pushvalue(L, i);
      return self.lauxlib.luaL_ref(L, lua.LUA_REGISTRYINDEX);
    };

    this.setFn(httpIdx, 'request', function () {
      if (self.need('net.http')) return 0;
      var t = self.abs(1);
      if (!self.isTable(t)) return self.fail('mc.http.request 需要一个选项表');
      var url = self.optStr(t, 'url', '');
      if (!url) return self.fail('mc.http.request 需要 url');
      var method = (self.optStr(t, 'method', 'GET') || 'GET').toUpperCase();
      var body = self.optStr(t, 'body', '');
      var timeout = self.optNum(t, 'timeout', 10000);
      if (!(timeout > 0) || timeout > LIMITS.httpMs) timeout = LIMITS.httpMs;
      var hidx = self.getField(t, 'headers');
      var headers = {};
      if (self.type(hidx) === lua.LUA_TTABLE) {
        var h = self.luaValueToJs(hidx);
        if (h && typeof h === 'object') headers = h;
      }
      lua.lua_pop(L, 1);
      var cbRef = readCb(2);
      if (cbRef === null) return self.fail('mc.http.request 需要 callback 函数');
      httpRequest(method, url, headers, body, timeout, cbRef);
      return 0;
    });

    this.setFn(httpIdx, 'get', function () {
      if (self.need('net.http')) return 0;
      var url = self.str(1) || '';
      if (!url) return self.fail('mc.http.get 需要 url');
      var cbRef = readCb(2);
      if (cbRef === null) return self.fail('mc.http.get 需要 callback 函数');
      httpRequest('GET', url, {}, '', 10000, cbRef);
      return 0;
    });

    this.setFn(httpIdx, 'post', function () {
      if (self.need('net.http')) return 0;
      var url = self.str(1) || '';
      if (!url) return self.fail('mc.http.post 需要 url');
      var body = self.str(2) || '';
      var cbRef = readCb(3);
      if (cbRef === null) return self.fail('mc.http.post 需要 callback 函数');
      httpRequest('POST', url, {}, body, 10000, cbRef);
      return 0;
    });

    lua.lua_setfield(L, mc, this.S('http'));

    // --- archive ---
    lua.lua_createtable(L, 0, 1);
    var arIdx = lua.lua_gettop(L);
    this.setFn(arIdx, 'open', function () {
      if (self.need('archive.read')) return 0;
      var t = self.abs(1);
      if (!self.isTable(t)) return self.fail('mc.archive.open 需要一个选项表');
      var accept = self.optStr(t, 'accept', '.mcpack,.mcaddon,.mcworld,.mctemplate,.mcstructure,.zip');
      var title = self.optStr(t, 'title', '选择一个包交给扩展处理');
      var cbRef = self.optFn(t, 'callback');
      if (cbRef === null) return self.fail('mc.archive.open 需要 callback 函数');
      if (!self.hooks.pickArchive) return self.fail('当前环境不支持打开包');
      self.hooks.pickArchive({ accept: accept, title: title }).then(function (file) {
        if (!file) return;
        return Archive.fromFile(file).then(function (ar) {
          self.archive = ar;
          var base = lua.lua_gettop(L);
          var hIdx = self.buildArchiveHandle(ar);
          lua.lua_rawgeti(L, lua.LUA_REGISTRYINDEX, cbRef);
          lua.lua_pushvalue(L, hIdx);
          self.beginCall();
          var r = lua.lua_pcall(L, 1, 0, 0);
          self.endCall();
          if (r !== 0) self.log('打开包回调出错：' + self.errText());
          lua.lua_settop(L, base);
        });
      }).catch(function (e) {
        self.log('打开包失败：' + e.message);
        if (self.hooks.toast) self.hooks.toast('打开包失败：' + e.message);
      });
      return 0;
    });
    lua.lua_setfield(L, mc, this.S('archive'));

    lua.lua_pushvalue(L, mc);
    lua.lua_setglobal(L, this.S('mc'));
    lua.lua_pop(L, 1);

    // 让 print 走扩展日志，而不是静默丢弃 (Send print output to the extension log instead of dropping it silently)
    lua.lua_pushcfunction(L, function () {
      var n = lua.lua_gettop(L), parts = [];
      for (var i = 1; i <= n; i++) {
        var v = self.luaValueToJs(i);
        parts.push(typeof v === 'string' ? v : JSON.stringify(v));
      }
      self.log(parts.join('\t'));
      return 0;
    });
    lua.lua_setglobal(L, this.S('print'));
  };

  /* 打开用户选的包 (Open the pack the user picked) */
  Archive.fromFile = function (file) {
    var Zip = getZipLib();
    return file.arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf);
      if (bytes.length > LIMITS.unpackedBytes) throw new Error('包超过 ' + fmtSize(LIMITS.unpackedBytes));
      return Zip.loadAsync(bytes).then(function (zip) {
        var entries = [], total = 0;
        zip.forEach(function (path, entry) {
          if (entry.dir) return;
          var perr = safeEntryPath(path);
          if (perr) throw new Error('包含不安全路径：' + path);
          entries.push({ path: path, entry: entry });
        });
        if (entries.length > LIMITS.entries) throw new Error('条目过多');
        var files = new Map();
        var seq = Promise.resolve();
        entries.forEach(function (it) {
          seq = seq.then(function () {
            return it.entry.async('uint8array').then(function (u8) {
              total += u8.length;
              if (u8.length > LIMITS.entryBytes) throw new Error('单个文件超过上限：' + it.path);
              if (total > LIMITS.unpackedBytes) throw new Error('解压后超过上限');
              files.set(it.path, u8);
            });
          });
        });
        return seq.then(function () { return new Archive(file.name, files); });
      });
    });
  };

  /* 生成 Lua 侧的 handle 表 (Build the handle table on the Lua side) */
  LuaHost.prototype.buildArchiveHandle = function (ar) {
    var lua = this.lua, L = this.L, self = this;
    lua.lua_createtable(L, 0, 14);
    var h = lua.lua_gettop(L);

    this.setFn(h, 'name', function () { lua.lua_pushstring(L, self.S(ar.name)); return 1; });
    this.setFn(h, 'type', function () { lua.lua_pushstring(L, self.S(ar.type)); return 1; });
    this.setFn(h, 'size', function () {
      var n = 0; ar.files.forEach(function (v) { n += v.length; });
      lua.lua_pushnumber(L, n); return 1;
    });
    this.setFn(h, 'count', function () { lua.lua_pushnumber(L, ar.files.size); return 1; });

    this.setFn(h, 'list', function () {
      if (self.need('archive.read')) return 0;
      self.pushValue2(ar.list());
      return 1;
    });

    this.setFn(h, 'exists', function () {
      if (self.need('archive.read')) return 0;
      lua.lua_pushboolean(L, ar.exists(self.str(1) || ''));
      return 1;
    });

    this.setFn(h, 'read', function () {
      if (self.need('archive.read')) return 0;
      var path = self.str(1);
      try {
        var u8 = ar.read(path);
        lua.lua_pushstring(L, u8);
      } catch (e) { return self.fail(e.message); }
      return 1;
    });

    this.setFn(h, 'readBase64', function () {
      if (self.need('archive.read')) return 0;
      var path = self.str(1);
      try { lua.lua_pushstring(L, self.S(b64FromBytes(ar.read(path)))); }
      catch (e) { return self.fail(e.message); }
      return 1;
    });

    this.setFn(h, 'write', function () {
      if (self.need('archive.write')) return 0;
      var path = self.str(1);
      var data = lua.lua_tostring(L, 2);
      if (!path) return self.fail('h.write 需要路径');
      if (data == null) return self.fail('h.write 第二个参数必须是字符串');
      try { ar.write(path, data); } catch (e) { return self.fail(e.message); }
      lua.lua_pushboolean(L, true);
      return 1;
    });

    this.setFn(h, 'writeBase64', function () {
      if (self.need('archive.write')) return 0;
      var path = self.str(1), b64 = self.str(2);
      try { ar.write(path, bytesFromB64(b64)); } catch (e) { return self.fail(e.message); }
      lua.lua_pushboolean(L, true);
      return 1;
    });

    this.setFn(h, 'remove', function () {
      if (self.need('archive.write')) return 0;
      ar.remove(self.str(1) || '');
      lua.lua_pushboolean(L, true);
      return 1;
    });

    this.setFn(h, 'manifest', function () {
      if (self.need('archive.read')) return 0;
      var m = ar.packManifest();
      if (!m) { lua.lua_pushnil(L); return 1; }
      self.pushValue2(m);
      return 1;
    });

    this.setFn(h, 'export', function () {
      if (self.need('archive.export')) return 0;
      var name = self.str(1) || ('导出-' + ar.name);
      if (!/\.(zip|mcpack|mcaddon|mcworld|mcstructure)$/i.test(name)) name += '.zip';
      self.toast('正在打包，完成后会提示保存位置');
      ar.exportBytes().then(function (u8) {
        return saveBytes(name, u8);
      }).then(function (ok) {
        self.toast(ok ? '已导出：' + name : '导出失败');
      }).catch(function (e) {
        self.toast('导出失败：' + e.message);
      });
      lua.lua_pushboolean(L, true);
      return 1;
    });

    this.setFn(h, 'close', function () {
      self.archive = null;
      lua.lua_pushboolean(L, true);
      return 1;
    });

    return h;
  };

  /* ---------------- 6.5 界面多语言（8 语言，跟随应用语言切换） ---------------- (---------------- 6.5 UI localisation (8 languages, follows the app language) ----------------) */

  var L10N = {
    '界面语言': { tw: '介面語言', en: 'Interface language', ja: '表示言語', ko: '인터페이스 언어', fr: "Langue de l'interface", de: 'Anzeigesprache' },
    '包内语言': { tw: '包內語言', en: 'Languages in package', ja: 'パッケージ内の言語', ko: '패키지 내 언어', fr: 'Langues du paquet', de: 'Sprachen im Paket' },
    '当前语言': { tw: '目前語言', en: 'Current language', ja: '現在の言語', ko: '현재 언어', fr: 'Langue actuelle', de: 'Aktuelle Sprache' },
    '切换语言': { tw: '切換語言', en: 'Switch language', ja: '言語を切り替え', ko: '언어 전환', fr: 'Changer de langue', de: 'Sprache wechseln' },
    '跟随系统（自动）': { tw: '跟隨系統（自動）', en: 'Follow system (auto)', ja: 'システムに従う（自動）', ko: '시스템 따르기(자동)', fr: 'Suivre le système (auto)', de: 'System folgen (auto)' },
    '语言已切换': { tw: '語言已切換', en: 'Language switched', ja: '言語を切り替えました', ko: '언어를 전환했습니다', fr: 'Langue changée', de: 'Sprache gewechselt' },
    '跟随系统': { tw: '跟隨系統', en: 'follows system', ja: 'システム連動', ko: '시스템 따름', fr: 'suit le système', de: 'folgt System' },
    '同语族': { tw: '同語族', en: 'same family', ja: '同系統', ko: '동일 계열', fr: 'même famille', de: 'gleiche Familie' },
    '手动指定': { tw: '手動指定', en: 'manual', ja: '手動指定', ko: '수동 지정', fr: 'manuel', de: 'manuell' },
    '已锁定': { tw: '已鎖定', en: 'locked', ja: '固定', ko: '고정됨', fr: 'verrouillé', de: 'gesperrt' },
    '标识': { tw: '識別碼', en: 'ID', ja: '識別子', ko: '식별자', fr: 'Identifiant', de: 'Kennung' },
    '作者': { tw: '作者', en: 'Author', ja: '作者', ko: '제작자', fr: 'Auteur', de: 'Autor' },
    '入口': { tw: '入口', en: 'Entry', ja: 'エントリー', ko: '진입점', fr: 'Entrée', de: 'Einstieg' },
    '安装时间': { tw: '安裝時間', en: 'Installed', ja: 'インストール日時', ko: '설치 시각', fr: "Date d'installation", de: 'Installiert' },
    '体积': { tw: '體積', en: 'Size', ja: 'サイズ', ko: '용량', fr: 'Taille', de: 'Größe' },
    '完整性': { tw: '完整性', en: 'Integrity', ja: '整合性', ko: '무결성', fr: 'Intégrité', de: 'Integrität' },
    '主页': { tw: '首頁', en: 'Homepage', ja: 'ホームページ', ko: '홈페이지', fr: "Page d'accueil", de: 'Startseite' },
    'checksums.json 校验通过': { tw: 'checksums.json 校驗通過', en: 'checksums.json verified', ja: 'checksums.json 検証済み', ko: 'checksums.json 검증됨', fr: 'checksums.json vérifié', de: 'checksums.json geprüft' },
    '未提供 checksums.json': { tw: '未提供 checksums.json', en: 'no checksums.json', ja: 'checksums.json なし', ko: 'checksums.json 없음', fr: 'checksums.json absent', de: 'kein checksums.json' },
    '扩展中心': { tw: '擴展中心', en: 'Extension Center', ja: '拡張センター', ko: '확장 센터', fr: "Centre d'extensions", de: 'Erweiterungszentrum' },
    '.mctoolbox · 无需改源码': { tw: '.mctoolbox · 免改原始碼', en: '.mctoolbox · no source edits', ja: '.mctoolbox · 本体改変なし', ko: '.mctoolbox · 소스 수정 불필요', fr: '.mctoolbox · sans modifier le code', de: '.mctoolbox · ohne Quellcode-Änderung' },
    '关闭': { tw: '關閉', en: 'Close', ja: '閉じる', ko: '닫기', fr: 'Fermer', de: 'Schließen' },
    '导入 .mctoolbox': { tw: '匯入 .mctoolbox', en: 'Import .mctoolbox', ja: '.mctoolbox を読み込む', ko: '.mctoolbox 가져오기', fr: 'Importer .mctoolbox', de: '.mctoolbox importieren' },
    '扩展工具': { tw: '擴展工具', en: 'Extension tools', ja: '拡張ツール', ko: '확장 도구', fr: "Outils d'extension", de: 'Erweiterungswerkzeuge' },
    '已安装扩展': { tw: '已安裝擴展', en: 'Installed extensions', ja: 'インストール済み拡張', ko: '설치된 확장', fr: 'Extensions installées', de: 'Installierte Erweiterungen' },
    '运行日志': { tw: '執行日誌', en: 'Run log', ja: '実行ログ', ko: '실행 로그', fr: "Journal d'exécution", de: 'Ausführungsprotokoll' },
    '（暂无日志）': { tw: '（暫無日誌）', en: '(no log yet)', ja: '（ログなし）', ko: '(로그 없음)', fr: '(aucun journal)', de: '(noch kein Protokoll)' },
    '还没有安装扩展': { tw: '還沒有安裝擴展', en: 'No extensions installed', ja: '拡張は未インストール', ko: '설치된 확장 없음', fr: 'Aucune extension installée', de: 'Keine Erweiterungen installiert' },
    '还没有扩展。把 .mctoolbox 导入后，它注册的工具会出现在上面。': { tw: '還沒有擴展。匯入 .mctoolbox 後，它註冊的工具會出現在上面。', en: 'No extensions yet. Import a .mctoolbox and its tools will appear above.', ja: '拡張はまだありません。.mctoolbox を読み込むと、登録したツールが上に表示されます。', ko: '아직 확장이 없습니다. .mctoolbox를 가져오면 등록한 도구가 위에 표시됩니다.', fr: "Aucune extension. Importez un .mctoolbox : ses outils apparaîtront ci-dessus.", de: 'Noch keine Erweiterung. Importiere eine .mctoolbox, dann erscheinen ihre Werkzeuge oben.' },
    '启用扩展后，扩展注册的工具会出现在这里。': { tw: '啟用擴展後，擴展註冊的工具會出現在這裡。', en: 'Enable an extension and the tools it registers will appear here.', ja: '拡張を有効にすると、登録したツールがここに表示されます。', ko: '확장을 활성화하면 등록한 도구가 여기에 표시됩니다.', fr: "Activez une extension : les outils enregistrés apparaîtront ici.", de: 'Aktiviere eine Erweiterung, dann erscheinen ihre Werkzeuge hier.' },
    '加载失败': { tw: '載入失敗', en: 'Load failed', ja: '読み込み失敗', ko: '로드 실패', fr: 'Échec du chargement', de: 'Laden fehlgeschlagen' },
    '已启用': { tw: '已啟用', en: 'Enabled', ja: '有効', ko: '활성', fr: 'Activée', de: 'Aktiv' },
    '加载中': { tw: '載入中', en: 'Loading', ja: '読み込み中', ko: '로드 중', fr: 'Chargement', de: 'Lädt' },
    '已停用': { tw: '已停用', en: 'Disabled', ja: '無効', ko: '비활성', fr: 'Désactivée', de: 'Deaktiviert' },
    '权限': { tw: '權限', en: 'Permissions', ja: '権限', ko: '권한', fr: 'Autorisations', de: 'Berechtigungen' },
    '无额外权限': { tw: '無額外權限', en: 'No extra permissions', ja: '追加権限なし', ko: '추가 권한 없음', fr: 'Aucune autorisation supplémentaire', de: 'Keine zusätzlichen Berechtigungen' },
    '停用': { tw: '停用', en: 'Disable', ja: '無効化', ko: '비활성화', fr: 'Désactiver', de: 'Deaktivieren' },
    '启用': { tw: '啟用', en: 'Enable', ja: '有効化', ko: '활성화', fr: 'Activer', de: 'Aktivieren' },
    '详情': { tw: '詳情', en: 'Details', ja: '詳細', ko: '상세', fr: 'Détails', de: 'Details' },
    '卸载': { tw: '卸載', en: 'Remove', ja: '削除', ko: '제거', fr: 'Supprimer', de: 'Entfernen' },
    '取消': { tw: '取消', en: 'Cancel', ja: 'キャンセル', ko: '취소', fr: 'Annuler', de: 'Abbrechen' },
    '确定': { tw: '確定', en: 'OK', ja: 'OK', ko: '확인', fr: 'OK', de: 'OK' },
    '是': { tw: '是', en: 'Yes', ja: 'はい', ko: '예', fr: 'Oui', de: 'Ja' },
    '正在打包，完成后会提示保存位置': { tw: '正在打包，完成後會提示儲存位置', en: 'Packaging… you will be asked where to save', ja: 'パッケージ作成中。完了後に保存先を確認します', ko: '패키징 중… 완료되면 저장 위치를 묻습니다', fr: 'Archivage… le dossier de sauvegarde sera demandé', de: 'Packen… danach wird der Speicherort abgefragt' },
    '扩展未启用': { tw: '擴展未啟用', en: 'Extension not enabled', ja: '拡張が有効ではありません', ko: '확장이 비활성 상태입니다', fr: 'Extension non activée', de: 'Erweiterung nicht aktiviert' },
    '扩展加载失败': { tw: '擴展載入失敗', en: 'Extension failed to load', ja: '拡張の読み込みに失敗', ko: '확장 로드 실패', fr: "Échec du chargement de l'extension", de: 'Erweiterung konnte nicht geladen werden' },
    'Lua 扩展运行在受限沙箱里：没有 io / os / require，读写不到系统文件，只能处理你主动交给它的包。': {
      tw: 'Lua 擴展執行在受限沙箱裡：沒有 io / os / require，讀寫不到系統檔案，只能處理你主動交給它的包。',
      en: 'Lua extensions run in a restricted sandbox: no io / os / require, no system files — only packages you hand over.',
      ja: 'Lua 拡張は制限されたサンドボックスで動作します：io / os / require はなく、システムファイルも触れません。渡したパッケージだけを扱えます。',
      ko: 'Lua 확장은 제한된 샌드박스에서 실행됩니다. io / os / require가 없고 시스템 파일에 접근할 수 없으며, 직접 넘긴 패키지만 다룹니다.',
      fr: "Les extensions Lua tournent dans un bac à sable restreint : pas de io / os / require, pas d'accès aux fichiers système, seulement les paquets fournis.",
      de: 'Lua-Erweiterungen laufen in einer Sandbox: kein io / os / require, kein Systemzugriff, nur übergebene Pakete.'
    },
    '扩展包就是 ZIP 改名，必须带 mctoolbox.json 清单和入口脚本才会被识别。': {
      tw: '擴展包就是 ZIP 改名，必須帶 mctoolbox.json 清單和入口腳本才會被識別。',
      en: 'An extension is a ZIP in disguise: it needs mctoolbox.json and an entry script to be recognized.',
      ja: '拡張は ZIP の拡張子変更です。mctoolbox.json とエントリースクリプトが必要です。',
      ko: '확장은 ZIP의 확장자만 바꾼 것입니다. mctoolbox.json과 진입 스크립트가 있어야 인식됩니다.',
      fr: "Une extension est un ZIP renommé : il faut mctoolbox.json et un script d'entrée pour être reconnue.",
      de: 'Eine Erweiterung ist ein umbenanntes ZIP: nur mit mctoolbox.json und Einstiegsskript wird sie erkannt.'
    },
    '注册扩展工具按钮': { tw: '註冊擴展工具按鈕', en: 'Register extension tool buttons', ja: '拡張ツールのボタンを登録', ko: '확장 도구 버튼 등록', fr: "Enregistrer des boutons d'outils", de: 'Werkzeugschaltflächen registrieren' },
    '弹出表单 / 确认框': { tw: '彈出表單 / 確認框', en: 'Show forms / confirm dialogs', ja: 'フォーム / 確認ダイアログを表示', ko: '양식 / 확인 대화상자 표시', fr: 'Afficher formulaires / confirmations', de: 'Formulare / Bestätigungen anzeigen' },
    '注册扩展界面文案': { tw: '註冊擴展介面文案', en: 'Register extension UI text', ja: '拡張 UI 文言を登録', ko: '확장 UI 문구 등록', fr: "Enregistrer les textes d'interface", de: 'Erweiterungstexte registrieren' },
    '保存扩展自己的设置（不落系统目录）': { tw: '儲存擴展自己的設定（不寫入系統目錄）', en: 'Store extension settings (not system files)', ja: '拡張の設定を保存（システム領域外）', ko: '확장 설정 저장(시스템 폴더 미사용)', fr: "Enregistrer les réglages de l'extension (hors système)", de: 'Erweiterungseinstellungen speichern (nicht im System)' },
    '读取用户交给扩展的包': { tw: '讀取使用者交給擴展的包', en: 'Read packages you hand over', ja: '渡したパッケージを読み取る', ko: '넘긴 패키지 읽기', fr: 'Lire les paquets fournis', de: 'Übergebene Pakete lesen' },
    '修改用户交给扩展的包': { tw: '修改使用者交給擴展的包', en: 'Modify the package', ja: 'パッケージを変更する', ko: '패키지 수정', fr: 'Modifier le paquet', de: 'Paket ändern' },
    '把修改后的包交回系统保存': { tw: '把修改後的包交回系統儲存', en: 'Save the edited package back', ja: '編集後のパッケージを保存', ko: '수정한 패키지 저장', fr: 'Réenregistrer le paquet modifié', de: 'Geändertes Paket speichern' },
    '访问扩展声明过的外部 HTTPS 接口（AI / 翻译 / 网页）': { tw: '存取擴展宣告過的外部 HTTPS 介面（AI / 翻譯 / 網頁）', en: 'Call declared external HTTPS APIs (AI / translation / web)', ja: '宣言済みの外部 HTTPS API を呼び出す（AI / 翻訳 / Web）', ko: '선언된 외부 HTTPS API 호출(AI/번역/웹)', fr: 'Appeler les API HTTPS déclarées (IA / traduction / web)', de: 'Deklarierte HTTPS-APIs aufrufen (KI / Übersetzung / Web)' }
  };

  var LANG_KEY = { 'zh-cn': 'zh', 'zh-tw': 'tw', 'en-us': 'en', 'en-gb': 'en', 'ja-jp': 'ja', 'ko-kr': 'ko', 'fr-fr': 'fr', 'de-de': 'de' };

  function currentLangKey() {
    var l = (document.documentElement.getAttribute('lang') || 'zh-CN').toLowerCase().replace(/_/g, '-');
    return LANG_KEY[l] || 'zh';
  }

  function T(zh) {
    var lang = currentLangKey();
    if (lang === 'zh') return zh;
    var v = L10N[zh];
    return (v && v[lang]) || zh;
  }

  function localizeNode(root) {
    if (!root || !document.createTreeWalker) return;
    var lang = currentLangKey();
    if (lang === 'zh') return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var nodes = [], n;
    while ((n = walker.nextNode())) {
      var raw = n.nodeValue, trimmed = raw.trim();
      if (!trimmed) continue;
      var hit = L10N[trimmed] && L10N[trimmed][lang];
      var out = null;
      if (hit) out = hit;
      else {
        var m1 = /^已安装 (\d+) 个扩展$/.exec(trimmed);
        if (m1) out = (lang === 'ja' ? '拡張 ' + m1[1] + ' 件をインストール済み' : lang === 'ko' ? '확장 ' + m1[1] + '개 설치됨' : lang === 'fr' ? m1[1] + ' extensions installées' : lang === 'de' ? m1[1] + ' Erweiterungen installiert' : m1[1] + ' extensions installed');
        var m2 = /^字段(\d+)$/.exec(trimmed);
        if (!out && m2) out = (lang === 'ja' ? '項目' : lang === 'ko' ? '필드' : lang === 'fr' ? 'Champ' : lang === 'de' ? 'Feld' : lang === 'tw' ? '欄位' : 'Field') + ' ' + m2[1];
      }
      if (out) nodes.push([n, raw.replace(trimmed, out)]);
    }
    nodes.forEach(function (p) { p[0].nodeValue = p[1]; });
    var attrs = ['title', 'placeholder', 'aria-label'];
    var els = root.querySelectorAll ? root.querySelectorAll('[title],[placeholder],[aria-label]') : [];
    for (var i = 0; i < els.length; i++) {
      for (var a = 0; a < attrs.length; a++) {
        var val = els[i].getAttribute(attrs[a]);
        if (val && L10N[val] && L10N[val][lang]) els[i].setAttribute(attrs[a], L10N[val][lang]);
      }
    }
  }

  function watchLang() {
    if (typeof MutationObserver === 'undefined') return;
    new MutationObserver(function () {
      localizeNode(document.getElementById('extOverlay'));
      // 系统语言变了，扩展卡片上的名字 / 描述要跟着换 (When the system language changes, extension card names / descriptions follow)
      try { render(); } catch (e) { }
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  }

  /* ---------------- 7. 扩展中心界面 ---------------- (---------------- 7. extension centre UI ----------------) */

  var state = {
    plugins: {},      // id -> record
    hosts: {},        // id -> LuaHost
    logs: [],
    ready: false,
    currentDialog: null
  };

  function pushLog(id, text) {
    state.logs.push({ t: nowIso(), id: id, text: String(text) });
    if (state.logs.length > 200) state.logs.shift();
    var box = document.getElementById('extLog');
    if (box) renderLogs();
  }

  function renderLogs() {
    var box = document.getElementById('extLog');
    if (!box) return;
    var lines = state.logs.slice(-40).map(function (l) { return '[' + l.t.slice(11) + '] ' + l.id + '  ' + l.text; });
    box.textContent = lines.length ? lines.join('\n') : '（暂无日志）';
  }

  function toast(text) {
    var el = document.getElementById('extToast');
    if (!el) return;
    el.textContent = String(text);
    el.classList.add('on');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('on'); }, 2600);
  }

  function overlay() {
    return document.getElementById('extOverlay');
  }

  function ensureUi() {
    if (document.getElementById('extOverlay')) return;
    var wrap = document.createElement('div');
    wrap.id = 'extOverlay';
    wrap.className = 'extvc';
    wrap.innerHTML =
      '<div class="extbox" role="dialog" aria-modal="true">' +
      '  <div class="exthead"><b>扩展中心</b><span class="extsub">.mctoolbox · 无需改源码</span><button id="extClose" class="ghost">关闭</button></div>' +
      '  <div class="extbody">' +
      '    <div class="extnote"><p>Lua 与 JS 扩展都运行在受限沙箱里：读不到系统文件，也起不了外部程序，只能处理你主动交给它的包。</p><p>扩展包就是 ZIP 改名，必须带 mctoolbox.json 清单和入口脚本（entry 或 engines）才会被识别。</p></div>' +
      '    <div class="extrow">' +
      '      <input type="file" id="extFile" accept=".mctoolbox,.zip" hidden>' +
      '      <button id="extImport" class="primary">导入 .mctoolbox</button>' +
      '      <span class="extmuted" id="extCount">—</span>' +
      '    </div>' +
      '    <h4 class="extsec">扩展工具</h4>' +
      '    <div id="extTools" class="exttools"></div>' +
      '    <h4 class="extsec">已安装扩展</h4>' +
      '    <div id="extList" class="extlist"></div>' +
      '    <h4 class="extsec">运行日志</h4>' +
      '    <pre id="extLog" class="extlog">（暂无日志）</pre>' +
      '  </div>' +
      '</div>' +
      '<div id="extDialog" class="extdlg" hidden></div>' +
      '<div id="extToast" class="exttoast"></div>';
    document.body.appendChild(wrap);

    document.getElementById('extClose').onclick = function () { wrap.classList.remove('on'); };
    document.getElementById('extImport').onclick = function () {
      var inp = document.getElementById('extFile');
      inp.value = '';
      inp.click();
    };
    document.getElementById('extFile').onchange = function (ev) {
      var f = ev.target.files && ev.target.files[0];
      if (f) importFile(f);
    };
    document.getElementById('extList').addEventListener('click', onListClick);
    document.getElementById('extTools').addEventListener('click', onToolClick);
    watchLang();
    render();
  }

  function render() {
    var list = document.getElementById('extList');
    if (!list) return;
    var ids = Object.keys(state.plugins);
    var count = document.getElementById('extCount');
    if (count) count.textContent = ids.length ? ('已安装 ' + ids.length + ' 个扩展') : '还没有安装扩展';

    if (!ids.length) {
      list.innerHTML = '<p class="extempty">还没有扩展。把 .mctoolbox 导入后，它注册的工具会出现在上面。</p>';
    } else {
      list.innerHTML = ids.sort().map(function (id) { return cardHtml(state.plugins[id]); }).join('');
    }

    var toolsBox = document.getElementById('extTools');
    if (toolsBox) {
      var items = [];
      ids.forEach(function (id) {
        var p = state.plugins[id], h = state.hosts[id];
        if (!p.enabled || !h) return;
        h.tools.forEach(function (t) {
          items.push('<button class="exttool" data-id="' + esc(id) + '" data-tool="' + esc(t.id) + '">' +
            '<b>' + esc(extToolTitle(p, t)) + '</b><span>' + esc(extText(p, 'name')) + (extToolDesc(p, t) ? ' · ' + esc(extToolDesc(p, t)) : '') + '</span></button>');
        });
      });
      toolsBox.innerHTML = items.length ? items.join('') :
        '<p class="extempty">启用扩展后，扩展注册的工具会出现在这里。</p>';
    }
    renderLogs();
    localizeNode(document.getElementById('extOverlay'));
  }

  var LANG_SRC_LABEL = { system: '跟随系统', family: '同语族', manual: '手动指定', locked: '已锁定' };

  function cardHtml(p) {
    var st = state.hosts[p.id];
    var dispName = extText(p, 'name');
    var dispAuthor = extText(p, 'author');
    var dispDesc = extText(p, 'description');
    var pk = pickExtLang(p);
    var langTag = '';
    if (pk) {
      langTag = '<span class="extlang" title="' + esc((LANG_LABEL[pk.code] || pk.code) + ' · ' + (T(LANG_SRC_LABEL[pk.src] || ''))) + '">' +
        esc(pk.code) + ' · ' + esc(T(LANG_SRC_LABEL[pk.src] || '')) + '</span>';
    }
    var status = '';
    if (p.enabled) {
      if (p.error) status = '<span class="exttag bad">加载失败</span>';
      else if (st) status = '<span class="exttag ok">已启用</span>';
      else status = '<span class="exttag wait">加载中</span>';
    } else status = '<span class="exttag off">已停用</span>';

    var perms = (p.manifest.permissions || []).map(function (k) {
      return '<code class="extperm" title="' + esc(PERMISSIONS[k]) + '">' + esc(k) + '</code>';
    }).join(' ') || '<span class="extmuted">无额外权限</span>';

    return '<div class="extcard" data-id="' + esc(p.id) + '">' +
      '<div class="exttop">' +
      (p.icon ? '<img class="exticon" src="' + p.icon + '" alt="">' : '<div class="exticon ph">' + esc(dispName.slice(0, 1)) + '</div>') +
      '<div class="extmain"><div class="extname">' + esc(dispName) +
      ' <span class="extver">v' + esc(p.version) + '</span>' + status + langTag + '</div>' +
      '<div class="extmeta">' + esc(p.id) + ' · ' + esc(dispAuthor) + '</div>' +
      '<div class="extdesc">' + esc(dispDesc) + '</div>' +
      '<div class="extmeta">权限 ' + perms + '</div></div></div>' +
      (p.error ? '<p class="exterr">' + esc(p.error) + '</p>' : '') +
      '<div class="extacts">' +
      '<button class="ghost" data-act="toggle">' + (p.enabled ? '停用' : '启用') + '</button>' +
      '<button class="ghost" data-act="detail">详情</button>' +
      '<button class="danger" data-act="remove">卸载</button>' +
      '</div></div>';
  }

  function onListClick(ev) {
    var btn = ev.target.closest ? ev.target.closest('button[data-act]') : null;
    if (!btn) return;
    var card = btn.closest('.extcard');
    var id = card && card.getAttribute('data-id');
    var act = btn.getAttribute('data-act');
    if (!id || !act) return;
    var p = state.plugins[id];
    if (!p) return;
    if (act === 'toggle') togglePlugin(id, !p.enabled);
    else if (act === 'detail') showDetail(p);
    else if (act === 'remove') removePlugin(id);
  }

  function onToolClick(ev) {
    var btn = ev.target.closest ? ev.target.closest('button[data-tool]') : null;
    if (!btn) return;
    runTool(btn.getAttribute('data-id'), btn.getAttribute('data-tool'));
  }

  /* ---------------- 8. 对话框 ---------------- (---------------- 8. dialogs ----------------) */

  function showDialog(opts) {
    return new Promise(function (resolve) {
      var box = document.getElementById('extDialog');
      if (!box) { resolve(null); return; }
      var fields = opts.fields || [];
      box.hidden = false;
      box.innerHTML =
        '<div class="extdlgbox">' +
        '<h3>' + esc(opts.title || '') + '</h3>' +
        (opts.text ? '<p class="extdlgtext">' + esc(opts.text) + '</p>' : '') +
        (fields.length ? '<div class="extform">' + fields.map(function (f, i) {
          var id = 'extf' + i, label = esc(f.label || f.key || ('字段' + (i + 1)));
          var val = f.default == null ? '' : f.default;
          var input;
          if (f.type === 'select') {
            var opts2 = (f.options || []).map(function (o) {
              var v = typeof o === 'object' ? o.value : o, t = typeof o === 'object' ? o.label : o;
              return '<option value="' + esc(v) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(t) + '</option>';
            }).join('');
            input = '<select id="' + id + '" data-key="' + esc(f.key) + '" data-type="string">' + opts2 + '</select>';
          } else if (f.type === 'checkbox') {
            input = '<label class="extcheck"><input id="' + id + '" data-key="' + esc(f.key) + '" data-type="boolean" type="checkbox"' + (val ? ' checked' : '') + '> ' + esc(f.placeholder || '是') + '</label>';
          } else if (f.type === 'textarea') {
            input = '<textarea id="' + id + '" data-key="' + esc(f.key) + '" data-type="string" rows="3" placeholder="' + esc(f.placeholder || '') + '">' + esc(val) + '</textarea>';
          } else {
            input = '<input id="' + id + '" data-key="' + esc(f.key) + '" data-type="' + (f.type === 'number' ? 'number' : 'string') + '" value="' + esc(val) + '" placeholder="' + esc(f.placeholder || '') + '">';
          }
          return '<label class="extfield">' + label + input + '</label>';
        }).join('') + '</div>' : '') +
        '<div class="extdlgbtns">' +
        '<button class="ghost" data-x="cancel">取消</button>' +
        '<button class="primary" data-x="ok">' + esc(opts.okText || '确定') + '</button>' +
        '</div></div>';

      function close(result) {
        box.hidden = true;
        box.innerHTML = '';
        resolve(result);
      }
      localizeNode(box);
      box.querySelector('[data-x="cancel"]').onclick = function () { close(null); };
      box.querySelector('[data-x="ok"]').onclick = function () {
        var values = {};
        box.querySelectorAll('[data-key]').forEach(function (el) {
          var k = el.getAttribute('data-key'), t = el.getAttribute('data-type');
          if (t === 'boolean') values[k] = !!el.checked;
          else if (t === 'number') values[k] = el.value === '' ? null : Number(el.value);
          else values[k] = el.value;
        });
        close(values);
      };
    });
  }

  /* ---------------- 6b. JS 宿主 ---------------- (---------------- 6b. JS host ----------------) */

  function safeConsole(id, hooks) {
    var out = {};
    ['log', 'info', 'warn', 'error', 'debug'].forEach(function (k) {
      out[k] = function () {
        var parts = [];
        for (var i = 0; i < arguments.length; i++) {
          var a = arguments[i];
          parts.push(typeof a === 'string' ? a : (function () { try { return JSON.stringify(a); } catch (e) { return String(a); } })());
        }
        if (hooks && hooks.log) hooks.log(id, '[' + k + '] ' + parts.join(' '));
      };
    });
    return out;
  }

  function JSHost(rec, hooks, zip) {
    this.rec = rec;
    this.hooks = hooks || {};
    this.zip = zip || null;
    this.tools = [];
    this.i18n = {};
    this.modules = {};
    this.closed = false;
    this.lang = 'js';
    this.deadline = 0;
    this.expired = false;
    this.mc = this.buildApi();
  }

  JSHost.prototype.hasPerm = function (p) {
    return (this.rec.manifest.permissions || []).indexOf(p) >= 0;
  };

  JSHost.prototype.need = function (p) {
    if (!this.hasPerm(p)) throw new Error('权限不足：扩展需要在 mctoolbox.json 的 permissions 里声明 "' + p + '"');
  };

  JSHost.prototype.log = function (text) {
    if (this.hooks.log) this.hooks.log(this.rec.id, String(text).slice(0, 4000));
  };

  JSHost.prototype.toast = function (text) {
    if (this.hooks.toast) this.hooks.toast(String(text).slice(0, 400));
  };

  JSHost.prototype.beginCall = function () {
    this.deadline = Date.now() + LIMITS.luaMs;
    this.expired = false;
  };

  JSHost.prototype.endCall = function () {
    this.deadline = 0;
  };

  JSHost.prototype.checkTime = function () {
    if (this.deadline && Date.now() > this.deadline) {
      this.expired = true;
      throw new Error('脚本执行超时（超过 ' + Math.round(LIMITS.luaMs / 1000) + ' 秒），已中断');
    }
  };

  JSHost.prototype.guard = function (fn, label) {
    var self = this;
    return function () {
      self.beginCall();
      try {
        var r = fn.apply(this, arguments);
        if (r && typeof r.then === 'function') {
          return r.then(function (v) { self.endCall(); return v; }, function (e) {
            self.endCall();
            if (self.hooks.log) self.hooks.log(self.rec.id, (label || '回调') + '出错：' + ((e && e.message) || e));
            throw e;
          });
        }
        self.endCall();
        return r;
      } catch (e) {
        self.endCall();
        throw e;
      }
    };
  };

  JSHost.prototype.langCode = function () {
    var lang = 'zh';
    try { lang = localStorage.getItem('mcbeLang') || (document && document.documentElement.lang) || 'zh'; } catch (e) { }
    return /^en/i.test(String(lang)) ? 'en' : 'zh';
  };

  JSHost.prototype.hostAllowed = function (host) {
    host = String(host || '').toLowerCase();
    var list = this.rec.manifest.allowHosts || [];
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (p === host) return true;
      if (p.indexOf('*.') === 0) {
        var suffix = p.slice(1);
        if (host.length > suffix.length && host.slice(-suffix.length) === suffix) return true;
      }
    }
    return false;
  };

  JSHost.prototype.httpRequest = function (opts, cb) {
    var self = this;
    var url = opts && opts.url;
    var method = String((opts && opts.method) || 'GET').toUpperCase();
    var headers = (opts && opts.headers) || {};
    var body = (opts && opts.body != null) ? String(opts.body) : '';
    var timeout = Number((opts && opts.timeout) || 10000);
    if (!(timeout > 0) || timeout > LIMITS.httpMs) timeout = LIMITS.httpMs;
    var done = false;
    var finish = function (res) {
      if (done) return;
      done = true;
      if (self.closed) return;
      try { cb(res); } catch (e) { self.log('http 回调出错：' + ((e && e.message) || e)); }
    };
    var fail = function (msg) { finish({ ok: false, error: String(msg) }); };
    var u;
    try { u = new URL(String(url)); } catch (e) { return fail('URL 不合法：' + url); }
    if (u.protocol !== 'https:') return fail('只允许 https:// 接口');
    if (!self.hostAllowed(u.hostname)) return fail('域名未在 allowHosts 里声明：' + u.hostname);
    var specs = self.rec.manifest.apiKeys || [];
    var spec = null;
    for (var ki = 0; ki < specs.length; ki++) {
      var sp = specs[ki];
      if (sp.host ? (sp.host === u.hostname.toLowerCase()) : true) { spec = sp; break; }
    }
    if (spec) {
      var keyVal = keyFor(self.rec.id, spec.name);
      if (!keyVal) return fail('该接口需要 API Key（' + spec.label + '），请先在扩展详情里填写');
      var hk = String(spec.header || 'Authorization').toLowerCase();
      var has = Object.keys(headers).some(function (k) { return String(k).toLowerCase() === hk; });
      if (!has) headers[spec.header || 'Authorization'] = String(spec.prefix || '') + keyVal;
    }
    if (typeof fetch !== 'function') return fail('当前环境不支持网络请求');
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () {
      if (ctrl) { try { ctrl.abort(); } catch (e) { } }
      fail('请求超时（' + timeout + ' ms）');
    }, timeout);
    var t0 = Date.now();
    var req = { method: method, headers: headers, redirect: 'follow' };
    if (ctrl) req.signal = ctrl.signal;
    if (body && method !== 'GET' && method !== 'HEAD') req.body = body;
    self.log('http ' + method + ' ' + u.href);
    fetch(u.href, req).then(function (res) {
      clearTimeout(timer);
      var finalUrl = u;
      try { if (res.url) finalUrl = new URL(res.url); } catch (e) { }
      return res.text().then(function (text) {
        if (!self.hostAllowed(finalUrl.hostname)) throw new Error('重定向到了未声明的域名：' + finalUrl.hostname);
        if (text.length > LIMITS.httpBytes) throw new Error('响应超过 ' + fmtSize(LIMITS.httpBytes));
        var json = null;
        try { json = JSON.parse(text); } catch (e) { }
        var hdrs = {};
        try { res.headers.forEach(function (v, k) { hdrs[k] = v; }); } catch (e) { }
        finish({
          ok: !!res.ok, status: res.status, statusText: res.statusText,
          url: finalUrl.href, headers: hdrs, body: text, json: json,
          ms: Date.now() - t0
        });
      });
    }).catch(function (e) {
      clearTimeout(timer);
      fail((e && e.message) || '请求失败');
    });
  };

  JSHost.prototype.buildArchiveHandle = function (ar) {
    var self = this;
    var h = {
      name: function () { return ar.name; },
      type: function () { return ar.type; },
      size: function () {
        var n = 0; ar.files.forEach(function (v) { n += v.length; }); return n;
      },
      count: function () { return ar.files.size; },
      list: function () { self.need('archive.read'); return ar.list(); },
      exists: function (p) { self.need('archive.read'); return ar.exists(String(p || '')); },
      read: function (p) { self.need('archive.read'); return ar.read(String(p || '')); },
      readText: function (p) {
        self.need('archive.read');
        return new TextDecoder('utf-8').decode(ar.read(String(p || '')));
      },
      readBase64: function (p) { self.need('archive.read'); return b64FromBytes(ar.read(String(p || ''))); },
      write: function (p, data) {
        self.need('archive.write');
        var u8 = (typeof data === 'string') ? new TextEncoder().encode(data) : new Uint8Array(data || []);
        ar.write(String(p || ''), u8); return true;
      },
      writeBase64: function (p, b64) {
        self.need('archive.write');
        var bin = atob(String(b64 || ''));
        var u8 = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        ar.write(String(p || ''), u8); return true;
      },
      remove: function (p) { self.need('archive.write'); ar.remove(String(p || '')); return true; },
      manifest: function () { self.need('archive.read'); return ar.packManifest(); },
      export: function (name) {
        self.need('archive.export');
        return ar.exportBytes().then(function (u8) { return saveBytes(name || '扩展导出.bin', u8); });
      },
      close: function () { }
    };
    return h;
  };

  JSHost.prototype.loadModule = function (path, cache) {
    var self = this;
    if (cache[path]) return cache[path].promise;
    var holder = { exports: {}, promise: null };
    cache[path] = holder;
    if (!this.zip) return Promise.reject(new Error('没有可读取的扩展包'));
    var f = this.zip.file(path);
    if (!f) return Promise.reject(new Error('模块不存在：' + path));
    holder.promise = f.async('string').then(function (src) {
      var fn;
      try {
        fn = new Function('mc', 'module', 'exports', 'require', 'console', src + '\n//# sourceURL=mctbox://' + path);
      } catch (e) {
        throw new Error('脚本语法错误（' + path + '）：' + e.message);
      }
      var req = function (r) { return self.resolveModule(path, r, cache).exportsSync; };
      fn(self.mc, holder, holder.exports, req, safeConsole(self.rec.id, self.hooks));
      return holder.exports;
    });
    return holder.promise;
  };

  JSHost.prototype.resolveModule = function (fromPath, req, cache) {
    var base = fromPath.indexOf('/') >= 0 ? fromPath.slice(0, fromPath.lastIndexOf('/') + 1) : '';
    var parts = base.split('/').filter(Boolean);
    String(req || '').split('/').forEach(function (p) {
      if (p === '' || p === '.') return;
      if (p === '..') { if (parts.length) parts.pop(); return; }
      parts.push(p);
    });
    var path = parts.join('/');
    if (safeEntryPath(path)) throw new Error('模块路径不合法：' + path);
    var holder = cache[path];
    if (holder) return { exportsSync: holder.exports };
    // 同步 require 无法等待异步读取，改成登记后由 mc.require 统一异步加载 (Synchronous require cannot await an async read, so it registers and lets mc.require load asynchronously)
    throw new Error('模块「' + path + '」还没加载，请先 await mc.require("' + path + '")');
  };

  JSHost.prototype.preload = function (paths) {
    var self = this;
    var seq = Promise.resolve();
    (paths || []).forEach(function (p) {
      seq = seq.then(function () { return self.loadModule(p, self.modules); });
    });
    return seq;
  };

  JSHost.prototype.buildApi = function () {
    var self = this;
    var mc = {};

    mc.version = function () { return APP_VERSION; };
    mc.log = function () {
      var parts = [];
      for (var i = 0; i < arguments.length; i++) {
        var a = arguments[i];
        parts.push(typeof a === 'string' ? a : (function () { try { return JSON.stringify(a); } catch (e) { return String(a); } })());
      }
      self.log(parts.join('\t'));
    };
    mc.toast = function (text) { if (text != null) self.toast(String(text)); };

    mc.json = {
      encode: function (v) { return JSON.stringify(v); },
      decode: function (s) { return JSON.parse(s); }
    };

    mc.i18n = {
      add: function (a, b) {
        self.need('i18n');
        addI18nTable(self.i18n, a);
        addI18nTable(self.i18n, b);
      },
      t: function (key, def) {
        return i18nLookup(self.rec, self.i18n, key, def);
      }
    };

    mc.store = {
      get: function (k) {
        self.need('storage');
        try { var v = localStorage.getItem(KV_PREFIX + self.rec.id + '.' + k); return v === null ? null : v; } catch (e) { return null; }
      },
      set: function (k, v) {
        self.need('storage');
        if (!k) throw new Error('mc.store.set 需要键名');
        var s = typeof v === 'string' ? v : JSON.stringify(v);
        var total = 0;
        try {
          for (var i = 0; i < localStorage.length; i++) {
            var key = localStorage.key(i);
            if (key && key.indexOf(KV_PREFIX + self.rec.id + '.') === 0) total += (localStorage.getItem(key) || '').length;
          }
          if (total + s.length > LIMITS.kvBytes) throw new Error('扩展设置超过 ' + fmtSize(LIMITS.kvBytes) + ' 上限');
          localStorage.setItem(KV_PREFIX + self.rec.id + '.' + k, s);
        } catch (e) { throw new Error('保存设置失败：' + e.message); }
        return true;
      },
      remove: function (k) { self.need('storage'); try { localStorage.removeItem(KV_PREFIX + self.rec.id + '.' + k); } catch (e) { } return true; },
      keys: function () {
        self.need('storage');
        var out = [], pre = KV_PREFIX + self.rec.id + '.';
        try {
          for (var i = 0; i < localStorage.length; i++) {
            var key = localStorage.key(i);
            if (key && key.indexOf(pre) === 0) out.push(key.slice(pre.length));
          }
        } catch (e) { }
        return out;
      }
    };

    mc.ui = {
      toast: mc.toast,
      registerTool: function (t) {
        self.need('ui.tool');
        t = t || {};
        var id = String(t.id || ''), title = String(t.title || '');
        if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(id)) throw new Error('工具 id 必须是 2–32 位小写字母/数字/下划线');
        if (!title) throw new Error('工具 title 不能为空');
        if (typeof t.run !== 'function') throw new Error('工具 run 必须是函数');
        var exist = self.tools.filter(function (x) { return x.id === id; })[0];
        if (exist) { exist.title = title; exist.desc = String(t.desc || ''); exist.ref = t.run; }
        else self.tools.push({ id: id, title: title, desc: String(t.desc || ''), ref: t.run });
        if (self.hooks.change) self.hooks.change();
      },
      dialog: function (o) {
        self.need('ui.dialog');
        o = o || {};
        var fields = Array.isArray(o.fields) ? o.fields : [];
        if (!self.hooks.dialog) return null;
        return self.hooks.dialog({ title: String(o.title || '扩展对话框'), text: String(o.text || ''), fields: fields }).then(function (values) {
          if (!values) return;
          if (typeof o.submit === 'function') {
            try { o.submit(values); } catch (e) { self.log('对话框回调出错：' + ((e && e.message) || e)); }
          }
        });
      },
      confirm: function (o) {
        self.need('ui.dialog');
        o = o || {};
        if (!self.hooks.confirm) return null;
        return self.hooks.confirm({ title: String(o.title || '请确认'), text: String(o.text || '确定继续吗？') }).then(function (ok) {
          if (typeof o.callback === 'function') {
            try { o.callback(!!ok); } catch (e) { self.log('确认回调出错：' + ((e && e.message) || e)); }
          }
        });
      }
    };

    mc.keys = {
      get: function (n) { var v = keyFor(self.rec.id, String(n || '').toUpperCase()); return v || null; },
      has: function (n) { return !!keyFor(self.rec.id, String(n || '').toUpperCase()); }
    };

    mc.http = {
      request: function (opts, cb) {
        self.need('net.http');
        if (typeof cb !== 'function') throw new Error('mc.http.request 需要 callback 函数');
        self.httpRequest(opts || {}, cb);
      },
      get: function (url, cb) {
        self.need('net.http');
        if (typeof cb !== 'function') throw new Error('mc.http.get 需要 callback 函数');
        self.httpRequest({ url: url, method: 'GET' }, cb);
      },
      post: function (url, body, cb) {
        self.need('net.http');
        if (typeof cb !== 'function') throw new Error('mc.http.post 需要 callback 函数');
        self.httpRequest({ url: url, method: 'POST', body: body }, cb);
      }
    };

    mc.archive = {
      open: function (o) {
        self.need('archive.read');
        o = o || {};
        var cb = o.callback;
        if (typeof cb !== 'function') throw new Error('mc.archive.open 需要 callback 函数');
        if (!self.hooks.pickArchive) throw new Error('当前环境不支持打开包');
        return self.hooks.pickArchive({ accept: String(o.accept || '.mcpack,.mcaddon,.mcworld,.mctemplate,.mcstructure,.zip'), title: String(o.title || '选择一个包交给扩展处理') }).then(function (file) {
          if (!file) return null;
          return Archive.fromFile(file).then(function (ar) {
            try { cb(self.buildArchiveHandle(ar)); } catch (e) { self.log('打开包回调出错：' + ((e && e.message) || e)); }
            return ar;
          });
        }).catch(function (e) {
          self.log('打开包失败：' + ((e && e.message) || e));
          if (self.hooks.toast) self.hooks.toast('打开包失败：' + ((e && e.message) || e));
        });
      }
    };

    // 模块加载：await mc.require('scripts/util.js') (Module loading: await mc.require('scripts/util.js'))
    mc.require = function (p) {
      var base = self.currentPath || '';
      var parts = base.indexOf('/') >= 0 ? base.slice(0, base.lastIndexOf('/') + 1).split('/') : [];
      parts = parts.filter(Boolean);
      String(p || '').split('/').forEach(function (x) {
        if (x === '' || x === '.') return;
        if (x === '..') { if (parts.length) parts.pop(); return; }
        parts.push(x);
      });
      return self.loadModule(parts.join('/'), self.modules);
    };

    return mc;
  };

  JSHost.prototype.runMain = function (path) {
    var self = this;
    this.currentPath = path;
    this.beginCall();
    return this.loadModule(path, this.modules).then(function (exports) {
      self.endCall();
      return exports;
    }, function (e) {
      self.endCall();
      throw e;
    });
  };

  JSHost.prototype.callRef = function (fn, arg) {
    if (typeof fn !== 'function') throw new Error('工具入口不是函数');
    this.beginCall();
    try {
      var r = fn(arg);
      this.endCall();
      return r;
    } catch (e) {
      this.endCall();
      throw e;
    }
  };

  JSHost.prototype.close = function () { this.closed = true; };


  /* ---------------- 9. 扩展载入 / 启停 ---------------- (---------------- 9. loading / enabling extensions ----------------) */

  function makeHooks(id) {
    return {
      log: function (pid, text) { pushLog(pid, text); },
      toast: toast,
      change: function () { render(); },
      dialog: function (o) { return showDialog(o); },
      confirm: function (o) {
        return showDialog({ title: o.title, text: o.text, fields: [], okText: '确定' }).then(function (v) { return !!v; });
      },
      pickArchive: function (o) { return pickFile(o.accept); }
    };
  }

  function pickFile(accept) {
    return new Promise(function (resolve) {
      var inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = accept || '*/*';
      inp.onchange = function () {
        resolve(inp.files && inp.files[0] ? inp.files[0] : null);
      };
      inp.click();
    });
  }

  function engineList(manifest) {
    if (manifest.engines && manifest.engines.length) return manifest.engines;
    return [{ lang: 'lua', main: manifest.entry }];
  }

  function loadPlugin(id) {
    var p = state.plugins[id];
    if (!p) return Promise.resolve();
    unloadPlugin(id);
    p.error = '';
    var Zip = getZipLib();
    var hosts = [];
    var combined = {
      id: id,
      lang: 'multi',
      tools: [],
      callRef: function (ref, arg) {
        var h = hosts[0];
        if (!h) throw new Error('扩展没有可用的脚本宿主');
        return h.callRef(ref, arg);
      },
      close: function () {
        hosts.forEach(function (h) { try { h.close(); } catch (e) { } });
      }
    };
    // 让脚本注册工具时界面就能看到已有宿主 (Register the extension's tools so the UI immediately sees the existing host)
    state.hosts[id] = combined;

    return Zip.loadAsync(p.bytes).then(function (zip) {
      var engines = engineList(p.manifest);
      var seq = Promise.resolve();
      engines.forEach(function (e) {
        seq = seq.then(function () {
          var f = zip.file(e.main);
          if (!f) throw new Error((e.lang === 'js' ? 'JS' : 'Lua') + ' 入口脚本不存在：' + e.main);
          return f.async('string').then(function (src) {
            combined.lang = engines.length > 1 ? 'multi' : e.lang;
            if (e.lang === 'js') {
              var jh = new JSHost(p, makeHooks(id), zip);
              jh.lang = 'js';
              var mods = [];
              Object.keys(zip.files).forEach(function (path) {
                var fe = zip.files[path];
                if (fe && !fe.dir && /^scripts\/.*\.js$/i.test(path)) mods.push(path);
              });
              return jh.preload(mods).then(function () {
                return jh.runMain(e.main);
              }).then(function () { hosts.push(jh); });
            }
            var lh = new LuaHost(p, makeHooks(id));
            lh.lang = 'lua';
            lh.runSource(src, '@' + e.main);
            hosts.push(lh);
          });
        });
      });
      return seq;
    }).then(function () {
      combined.tools = [];
      hosts.forEach(function (h) {
        h.tools.forEach(function (t) {
          var copy = { id: t.id, title: t.title, desc: t.desc, ref: t.ref, _host: h };
          combined.tools.push(copy);
        });
      });
      combined.callRef = function (ref, arg, tool) {
        var h = (tool && tool._host) || hosts[0];
        if (!h) throw new Error('扩展没有可用的脚本宿主');
        return h.callRef(ref, arg);
      };
      var langs = hosts.map(function (h) { return h.lang; });
      pushLog(id, '已加载 v' + p.manifest.version + '（' + langs.join('+') + '，工具 ' + combined.tools.length + ' 个）');
      p.error = '';
      render();
    }).catch(function (e) {
      p.error = String(e.message || e);
      unloadPlugin(id);
      delete state.hosts[id];
      pushLog(id, '加载失败：' + p.error);
      render();
    });
  }

  function unloadPlugin(id) {
    var h = state.hosts[id];
    if (h) { try { h.close(); } catch (e) { } delete state.hosts[id]; }
  }

  function togglePlugin(id, enabled) {
    var p = state.plugins[id];
    if (!p) return;
    p.enabled = !!enabled;
    dbPut(p).then(function () {
      if (p.enabled) loadPlugin(id);
      else { unloadPlugin(id); render(); }
    }).catch(function (e) { toast('保存状态失败：' + e.message); });
  }

  function removePlugin(id) {
    showDialog({ title: '卸载扩展', text: '确定卸载「' + extText(state.plugins[id], 'name') + '」？扩展保存的设置会一起清除。', fields: [], okText: '卸载' })
      .then(function (ok) {
        if (!ok) return;
        unloadPlugin(id);
        delete state.plugins[id];
        try {
          var prefix = KV_PREFIX + id + '.';
          var keys = [];
          for (var i = 0; i < localStorage.length; i++) {
            var k = localStorage.key(i);
            if (k && k.indexOf(prefix) === 0) keys.push(k);
          }
          keys.forEach(function (k) { localStorage.removeItem(k); });
        } catch (e) { }
        try {
          localStorage.removeItem('mctbox.lang.' + id);
          localStorage.removeItem('mctbox.langlock.' + id);
        } catch (e) { }
        dbDel(id).then(function () { render(); toast('已卸载'); });
      });
  }

  function runTool(id, toolId) {
    var h = state.hosts[id], p = state.plugins[id];
    if (!h || !p) { toast('扩展未启用'); return; }
    var t = h.tools.filter(function (x) { return x.id === toolId; })[0];
    if (!t) { toast('工具不存在'); return; }
    try {
      var r = h.callRef(t.ref, undefined, t);
      if (r && typeof r.then === 'function') {
        r.then(function () { }, function (e) {
          pushLog(id, '工具出错：' + ((e && e.message) || e));
          toast('「' + t.title + '」出错：' + ((e && e.message) || e));
        });
      }
      pushLog(id, '运行工具：' + t.title);
    } catch (e) {
      pushLog(id, '工具出错：' + e.message);
      toast('「' + t.title + '」出错：' + e.message);
    }
  }

  /* ---------------- 10. 导入 ---------------- (---------------- 10. import ----------------) */

  function importFile(file) {
    if (!/\.mctoolbox$/i.test(file.name) && !/\.zip$/i.test(file.name)) {
      toast('请选择 .mctoolbox 文件');
      return;
    }
    toast('正在校验扩展包…');
    file.arrayBuffer().then(function (buf) {
      return readPackage(new Uint8Array(buf), file.name);
    }).then(function (pkg) {
      var m = pkg.manifest;
      var existing = state.plugins[m.id];
      var dft = pkg.lang && pkg.lang.default ? pkg.lang.texts[pkg.lang.default] || {} : {};
      var langInfo = pkg.lang
        ? (pkg.lang.codes.length + ' 种语言（' + pkg.lang.codes.join('、') + '），默认 ' + pkg.lang.default)
        : '—';
      var lines = [
        '名称：' + (dft.name || m.name) + '（v' + m.version + '）',
        '标识：' + m.id,
        '作者：' + (dft.author || m.author),
        '语言：' + langInfo,
        '文件：' + pkg.files.length + ' 个，解压后 ' + fmtSize(pkg.unpacked),
        '权限：' + ((m.permissions || []).length ? m.permissions.join('、') : '无'),
        pkg.checksums ? '完整性：checksums.json 校验通过' : '完整性：未提供 checksums.json',
        existing ? '⚠ 已安装同 ID 扩展，导入会覆盖' : ''
      ].filter(Boolean).join('\n');
      var warn = pkg.result.warnings.length ? '\n提示：' + pkg.result.warnings.join('；') : '';

      return showDialog({
        title: '安装扩展',
        text: lines + warn,
        fields: [],
        okText: existing ? '覆盖安装并启用' : '安装并启用'
      }).then(function (ok) {
        if (!ok) return;
        var rec = {
          id: m.id, name: m.name, version: m.version, author: m.author,
          description: m.description, manifest: m, permissions: m.permissions,
          bytes: pkg.bytes.buffer.slice(pkg.bytes.byteOffset, pkg.bytes.byteOffset + pkg.bytes.byteLength),
          icon: pkg.result.iconDataUrl || '',
          enabled: true,
          installedAt: nowIso(),
          warnings: pkg.result.warnings,
          hasChecksums: !!pkg.checksums,
          fileCount: pkg.files.length,
          size: pkg.bytes.length,
          entry: m.entry,
          lang: pkg.lang
        };
        return dbPut(rec).then(function () {
          state.plugins[m.id] = rec;
          return loadPlugin(m.id);
        }).then(function () {
          var p = state.plugins[m.id];
          toast(p && p.error ? '已安装，但加载失败：' + p.error : '扩展已安装并启用');
        });
      });
    }).then(function () {
    }).catch(function (e) {
      var detail = e.detail ? '\n' + e.detail.errors.join('\n') : '';
      showDialog({ title: '扩展包无法识别', text: String(e.message || e) + detail, fields: [], okText: '知道了' });
    });
  }

  /* ---------------- 11. 详情 ---------------- (---------------- 11. details ----------------) */

  function keyBox(m) {
    var list = m.apiKeys || [];
    if (!list.length) return '';
    var rows = list.map(function (k, i) {
      var val = keyFor(m.id, k.name);
      return '<li class="extkeyrow">' +
        '<label>' + esc(k.label) + (k.url ? ' <a href="' + esc(k.url) + '" target="_blank" rel="noopener">获取</a>' : '') + '</label>' +
        '<input type="password" data-key="' + esc(k.name) + '" placeholder="' + (val ? '已保存，可覆盖' : '必填，否则调用会被拒绝') + '" autocomplete="off">' +
        '<button class="ghost" data-keysave="' + esc(k.name) + '">保存</button>' +
        '</li>';
    }).join('');
    return '<h4 class="extsec">API Key（只存在本机，不上传）</h4><ul class="extkeylist">' + rows + '</ul>';
  }

  function langSection(p) {
    if (!p.lang || !p.lang.codes || !p.lang.codes.length) return '';
    var pk = pickExtLang(p);
    var cur = langPref(p.id);
    var opts = '<option value="system"' + (cur && cur !== 'system' ? '' : ' selected') + '>' + esc(T('跟随系统（自动）')) + '</option>';
    p.lang.codes.forEach(function (c) {
      opts += '<option value="' + esc(c) + '"' + (cur === c ? ' selected' : '') + '>' + esc(c + ' · ' + (LANG_LABEL[c] || c)) + '</option>';
    });
    var avail = p.lang.codes.map(function (c) { return '<code class="extperm">' + esc(c) + '</code>'; }).join(' ');
    return '<h4 class="extsec">' + esc(T('界面语言')) + '</h4>' +
      '<p class="extlangline">' + esc(T('包内语言')) + '：' + avail + '</p>' +
      '<p class="extlangline">' + esc(T('当前语言')) + '：<code>' + esc(pk ? pk.code : '—') + '</code> · ' +
      esc(pk ? T(LANG_SRC_LABEL[pk.src] || '') : '') + '（' + esc(pk ? (LANG_LABEL[pk.code] || '') : '') + '）</p>' +
      '<label class="extfield">' + esc(T('切换语言')) +
      '<select data-extlang>' + opts + '</select></label>';
  }

  function showDetail(p) {
    var m = p.manifest;
    var dispName = extText(p, 'name');
    var dispDesc = extText(p, 'description');
    var dispAuthor = extText(p, 'author');
    var perms = (m.permissions || []).map(function (k) {
      return '<li><code>' + esc(k) + '</code> — <span>' + esc(PERMISSIONS[k]) + '</span></li>';
    }).join('') || '<li class="extmuted">未声明任何权限</li>';
    var box = document.getElementById('extDialog');
    box.hidden = false;
    box.innerHTML =
      '<div class="extdlgbox extdetail">' +
      '<h3>' + esc(dispName) + ' <span class="extver">v' + esc(m.version) + '</span></h3>' +
      '<p class="extdlgtext">' + esc(dispDesc) + '</p>' +
      '<table class="exttable">' +
      '<tr><th>标识</th><td>' + esc(m.id) + '</td></tr>' +
      '<tr><th>作者</th><td>' + esc(dispAuthor) + '</td></tr>' +
      '<tr><th>入口</th><td>' + ((m.engines && m.engines.length) ? m.engines.map(function (e) { return '<code>' + esc(e.lang + ' · ' + e.main) + '</code>'; }).join('<br>') : '<code>' + esc(m.entry) + '</code>') + '</td></tr>' +
      '<tr><th>安装时间</th><td>' + esc(p.installedAt) + '</td></tr>' +
      '<tr><th>体积</th><td>' + fmtSize(p.size) + ' / ' + (p.fileCount || 0) + ' 个文件</td></tr>' +
      '<tr><th>完整性</th><td>' + (p.hasChecksums ? 'checksums.json 校验通过' : '未提供 checksums.json') + '</td></tr>' +
      (m.homepage ? '<tr><th>主页</th><td>' + esc(m.homepage) + '</td></tr>' : '') +
      '</table>' +
      langSection(p) +
      keyBox(m) +
      '<h4 class="extsec">权限</h4><ul class="extpermlist">' + perms + '</ul>' +
      (p.warnings && p.warnings.length ? '<h4 class="extsec">提示</h4><ul class="extpermlist">' + p.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>' : '') +
      '<div class="extdlgbtns"><button class="primary" data-x="close">关闭</button></div>' +
      '</div>';
    Array.prototype.forEach.call(box.querySelectorAll('[data-keysave]'), function (btn) {
      btn.onclick = function () {
        var name = btn.getAttribute('data-keysave');
        var input = box.querySelector('input[data-key="' + name + '"]');
        var v = (input && input.value || '').trim();
        if (!v) { toast('请先填写 Key'); return; }
        if (!setKeyFor(m.id, name, v)) { toast('保存失败：浏览器存储不可用'); return; }
        input.value = '';
        input.placeholder = '已保存，可覆盖';
        toast('已保存 ' + name);
      };
    });
    localizeNode(box);
    var langSel = box.querySelector('[data-extlang]');
    if (langSel) {
      langSel.onchange = function () {
        var v = langSel.value;
        setLangPref(p.id, v === 'system' ? '' : v);
        render();
        toast(T('语言已切换') + '：' + (v === 'system' ? T('跟随系统（自动）') : v));
        showDetail(p);
      };
    }
    box.querySelector('[data-x="close"]').onclick = function () { box.hidden = true; box.innerHTML = ''; };
  }

  /* ---------------- 12. 启动 ---------------- (---------------- 12. startup ----------------) */

  function boot() {
    ensureUi();
    var btn = document.getElementById('btnExt');
    if (btn) {
      btn.onclick = function () {
        var o = overlay();
        o.classList.add('on');
        render();
      };
    }

    // 首页「选择文件」里直接选 .mctoolbox 时交给扩展中心导入，不让主程序当普通包解析 (Picking a .mctoolbox in the home screen's "choose file" hands it to the extension centre instead of parsing it as a plain pack)
    var fileInput = document.getElementById('fileInput');
    if (fileInput) {
      fileInput.addEventListener('change', function (ev) {
        var files = Array.prototype.slice.call(ev.target.files || []);
        var box = files.filter(function (f) { return /\.mctoolbox$/i.test(f.name); });
        if (!box.length) return;
        ev.stopImmediatePropagation();
        ev.preventDefault();
        ev.target.value = '';
        overlay().classList.add('on');
        importFile(box[0]);
      }, true);
    }
    dbList().then(function (rows) {
      state.plugins = {};
      rows.forEach(function (r) { state.plugins[r.id] = r; });
      state.ready = true;
      render();
      var seq = Promise.resolve();
      rows.forEach(function (r) {
        if (r.enabled) seq = seq.then(function () { return loadPlugin(r.id); });
      });
      return seq;
    }).catch(function (e) {
      pushLog('system', '扩展库读取失败：' + (e.message || e));
      toast('扩展库读取失败：' + (e.message || e));
      state.ready = true;
    });
  }

  /* ---------------- 13. 导出（供测试 / 控制台） ---------------- (---------------- 13. export (for tests / console) ----------------) */

  var API = {
    APP_VERSION: APP_VERSION,
    PERMISSIONS: PERMISSIONS,
    LIMITS: LIMITS,
    validateManifest: validateManifest,
    safeEntryPath: safeEntryPath,
    readPackage: readPackage,
    readLangPack: readLangPack,
    validateLangIndex: validateLangIndex,
    validateLangFile: validateLangFile,
    LANGS33: LANGS33,
    LANG_LABEL: LANG_LABEL,
    normLangCode: normLangCode,
    systemLang: systemLang,
    pickExtLang: pickExtLang,
    extText: extText,
    setLangPref: setLangPref,
    detectType: detectType,
    LuaHost: LuaHost,
    JSHost: JSHost,
    loadPlugin: loadPlugin,
    unloadPlugin: unloadPlugin,
    Archive: Archive,
    state: state
  };

  if (typeof window !== 'undefined') window.MCTBoxExt = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;

  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    if (document.readyState === 'complete') setTimeout(boot, 300);
    else window.addEventListener('load', function () { setTimeout(boot, 300); });
  }
})();
