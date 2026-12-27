/*!
 * MC工具箱 1.3.0 · 原版译名在线取用（* MC Toolbox 1.3.0 · vanilla names fetched on demand）
 *
 * 以前 lang/vanilla/ 里为 33 种界面语言各存一份「ID → 译名」平行数组，lang/loader.js 在每次启动时用
 * document.write 把它们全部加载，约 1.2 MB 常驻内存。现在只留「ID → 游戏自带翻译键」这份键名表
 * （js/vanilla-keys.js，87 KB），译文按界面语言从官方仓库现取：
 *   · 基岩版：Mojang/bedrock-samples 的 resource_pack/texts/<locale>.lang（27 种）
 *   · 基岩版没出的 6 种（ro/vi/th/ar/he/hi）：官方 Java 语言文件 assets/minecraft/lang/<xx_xx>.json
 * 取到后写 IndexedDB（30 天过期），下次直接命中缓存。
 *
 * (Previously lang/vanilla/ held one ID -> name array per UI language and lang/loader.js document.wrote all of
 *  them at startup (~1.2 MB resident). Now only the ID -> built-in translation key map ships (js/vanilla-keys.js,
 *  87 KB) and the names are fetched per UI language from the official repositories: bedrock-samples
 *  resource_pack/texts/<locale>.lang for the 27 Bedrock locales, and the official Java lang JSON for the 6
 *  Bedrock does not ship. Results go into IndexedDB with a 30-day freshness window.)
 */
(function () {
  'use strict';
  if (window.MCVanillaLang && window.MCVanillaLang.__v === '1.3.0') return;

  var V = '1.3.0';
  var DBNAME = 'mctoolbox-lang';
  var STORE = 'texts';
  var DBVER = 1;
  var MAXAGE = 30 * 24 * 3600 * 1000;

  var BASES = [
    'https://gcore.jsdelivr.net/gh/Mojang/bedrock-samples@main/',
    'https://cdn.jsdelivr.net/gh/Mojang/bedrock-samples@main/',
    'https://fastly.jsdelivr.net/gh/Mojang/bedrock-samples@main/',
    'https://raw.githubusercontent.com/Mojang/bedrock-samples/main/',
    'https://gh-proxy.com/https://raw.githubusercontent.com/Mojang/bedrock-samples/main/',
    'https://ghfast.top/https://raw.githubusercontent.com/Mojang/bedrock-samples/main/'
  ];
  var PATH = 'resource_pack/texts/';

  /* 基岩版语言文件里没有的 6 种，走官方 Java 语言文件（用 Java 自己的语言代码）
     (the 6 locales Bedrock does not ship take the official Java language file, with Java's own codes) */
  var JAVA = { ro_RO: 'ro_ro', vi_VN: 'vi_vn', th_TH: 'th_th', ar_SA: 'ar_sa', he_IL: 'he_il', hi_IN: 'hi_in' };
  var JBASES = [
    'https://gcore.jsdelivr.net/gh/InventivetalentDev/minecraft-assets@1.21.4/assets/minecraft/lang/',
    'https://cdn.jsdelivr.net/gh/InventivetalentDev/minecraft-assets@1.21.4/assets/minecraft/lang/',
    'https://fastly.jsdelivr.net/gh/InventivetalentDev/minecraft-assets@1.21.4/assets/minecraft/lang/',
    'https://raw.githubusercontent.com/InventivetalentDev/minecraft-assets/1.21.4/assets/minecraft/lang/'
  ];

  var SELF = (document.currentScript && document.currentScript.src) || '';
  var ROOT = window.MCVL_ROOT || (SELF ? SELF.replace(/js\/vanilla-lang\.js.*$/, '') : '');

  var mem = Object.create(null);        /* loc -> entry{arr, map, flavor, src, hit, ms, at} */
  var enMap = null;                     /* Java 那 6 种用它补基岩独有方块（英文官方名） (English names fill Bedrock-only blocks for the 6 Java locales) */
  var pending = Object.create(null);    /* loc -> Promise */
  var idx = null;

  /* ---------------- 基础工具 (basics) ---------------- */
  function norm(loc) {
    var s = String(loc || '').trim();
    if (!s) return 'zh_CN';
    return s.replace('-', '_');
  }

  function baseId(raw) {
    var t = String(raw == null ? '' : raw).trim();
    var br = t.indexOf('[');
    if (br >= 0) t = t.slice(0, br);
    if (t.indexOf('legacy:') === 0) return t;
    var c = t.indexOf(':');
    if (c >= 0) t = t.slice(c + 1);
    return t;
  }

  function idList() {
    var src = window.MCBE_VANILLA_IDS;
    if (Array.isArray(src)) return src;
    if (src && typeof src.length === 'number') return Array.prototype.slice.call(src);
    return [];
  }

  function idIndex() {
    if (idx) return idx;
    idx = Object.create(null);
    var list = idList();
    for (var i = 0; i < list.length; i++) idx[baseId(list[i])] = i;
    return idx;
  }

  function keys() { return window.MCBE_VANILLA_KEYS || {}; }

  function keyFor(raw) {
    return keys()[baseId(raw)] || '';
  }

  /* 查一个 ID 的名字：键名表命中就用它，没命中按官方命名习惯现凑键名，这样新版本方块也不会只剩裸 ID
     (resolve a name: the key map first, then the official naming conventions, so new blocks still resolve) */
  function lookup(entry, raw) {
    if (!entry || !entry.map) return '';
    var b = baseId(raw);
    if (!b) return '';
    var m = entry.map, k;
    if (entry.flavor === 'java') {
      return m['block.minecraft.' + b] || m['item.minecraft.' + b] || m['entity.minecraft.' + b] || '';
    }
    k = keyFor(b);
    if (k && m[k]) return m[k];
    return m['tile.' + b + '.name'] || m['item.' + b + '.name'] || m['entity.' + b + '.name'] ||
      m['tile.' + b] || m['item.' + b] || m['entity.' + b] || '';
  }

  /* Java 语言文件只有 Java 也有的方块；基岩独有（双层台阶、铜工具、硫磺这类）用官方英文名补上，
     和旧版译名表的处理一致 (Java files lack Bedrock-only blocks; fill those with the official English name, same as the old tables) */
  function lookupJava(entry, raw) {
    var hit = lookup(entry, raw);
    if (hit || !entry.enMap) return hit;
    return lookup({ map: entry.enMap, flavor: 'bedrock' }, raw);
  }

  /* ---------------- 语言文件解析 (parsing) ---------------- */
  function parseLang(text) {
    if (!text) return null;
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var map = Object.create(null), n = 0;
    var lines = text.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line || line.charAt(0) === '#') continue;
      var eq = line.indexOf('=');
      if (eq <= 0) continue;
      var k = line.slice(0, eq).trim();
      /* 只要方块 / 物品 / 生物名：tile.* / item.* / entity.*（收纳袋这类是 item.bundle，不带 .name）
         (only tile./item./entity. keys; some like item.bundle carry no .name suffix) */
      if (!/^(tile|item|entity)\./.test(k)) continue;
      var val = line.slice(eq + 1).trim();
      if (val) { map[k] = val; n++; }
    }
    return n ? map : null;
  }

  function parseJava(text) {
    if (!text) return null;
    var all;
    try { all = JSON.parse(text); } catch (e) { return null; }
    var map = Object.create(null), n = 0;
    for (var k in all) {
      if (!Object.prototype.hasOwnProperty.call(all, k)) continue;
      if (!/^(block|item|entity)\.minecraft\./.test(k)) continue;
      var val = all[k];
      if (typeof val === 'string' && val) { map[k] = val; n++; }
    }
    return n ? map : null;
  }

  function buildArray(entry) {
    var list = idList(), arr = new Array(list.length), hit = 0;
    for (var i = 0; i < list.length; i++) {
      var v = (entry.flavor === 'java' ? lookupJava(entry, list[i]) : lookup(entry, list[i])) || '';
      if (v) hit++;
      arr[i] = v;
    }
    entry.arr = arr;
    entry.hit = hit;
    return entry;
  }

  function publish(loc, entry) {
    mem[loc] = entry;
    var N = window.MCBE_VANILLA_NAMES || (window.MCBE_VANILLA_NAMES = {});
    N[loc] = entry.arr;
    try {
      document.dispatchEvent(new CustomEvent('mcvanilla:ready', { detail: { locale: loc, source: entry.src, count: entry.arr.length, hit: entry.hit } }));
    } catch (e) { /* 老 WebView 没有 CustomEvent 就算了 (no CustomEvent, skip) */ }
  }

  /* ---------------- IndexedDB 缓存 (cache) ---------------- */
  function db() {
    return new Promise(function (resolve) {
      if (!window.indexedDB) return resolve(null);
      var req;
      try { req = indexedDB.open(DBNAME, DBVER); } catch (e) { return resolve(null); }
      req.onupgradeneeded = function () {
        var d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { resolve(null); };
      req.onblocked = function () { resolve(null); };
    });
  }

  function cacheGet(loc, flavor) {
    return db().then(function (d) {
      if (!d) return null;
      return new Promise(function (resolve) {
        var tx;
        try { tx = d.transaction(STORE, 'readonly'); } catch (e) { return resolve(null); }
        var rq = tx.objectStore(STORE).get(loc + '|' + flavor + '@' + V);
        rq.onsuccess = function () { resolve(rq.result || null); };
        rq.onerror = function () { resolve(null); };
      }).then(function (rec) {
        try { d.close(); } catch (e) {}
        return rec && rec.text ? rec : null;
      });
    });
  }

  function cachePut(loc, flavor, text) {
    return db().then(function (d) {
      if (!d) return false;
      return new Promise(function (resolve) {
        var tx;
        try { tx = d.transaction(STORE, 'readwrite'); } catch (e) { return resolve(false); }
        tx.objectStore(STORE).put({ text: text, at: Date.now(), v: V, flavor: flavor }, loc + '|' + flavor + '@' + V);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { resolve(false); };
        tx.onabort = function () { resolve(false); };
      }).then(function (ok) { try { d.close(); } catch (e) {} return ok; });
    });
  }

  /* ---------------- 取官方语言文件 (fetch from the official repositories) ---------------- */
  function grab(url, ms) {
    return new Promise(function (resolve, reject) {
      var done = false, ctl = null, timer = null;
      function fin(ok, val) {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        if (ok) resolve(val); else reject(val);
      }
      try { ctl = new AbortController(); } catch (e) {}
      timer = setTimeout(function () {
        try { if (ctl) ctl.abort(); } catch (e) {}
        fin(false, new Error('timeout'));
      }, ms || 9000);
      fetch(url, ctl ? { signal: ctl.signal, cache: 'no-cache' } : { cache: 'no-cache' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      }).then(function (t) { fin(true, t); }, function (e) { fin(false, e); });
    });
  }

  function chain(bases, file, ms) {
    var i = 0;
    function next() {
      if (i >= bases.length) return Promise.reject(new Error('全部镜像都没取到 (all mirrors failed)'));
      var url = bases[i++] + file;
      return grab(url, ms || 9000).then(function (text) {
        if (!text || text.length < 200) throw new Error('empty');
        return { text: text, url: url };
      }, next);
    }
    return next();
  }

  function fetchLang(loc) {
    if (JAVA[loc]) {
      return chain(JBASES, JAVA[loc] + '.json').then(function (got) {
        got.flavor = 'java';
        return got;
      }, function () {
        /* Java 也取不到就用英文兜着，至少不是裸 ID (fall back to English rather than raw IDs) */
        return chain(BASES, PATH + 'en_US.lang').then(function (g) { g.flavor = 'bedrock'; g.fallbackOf = 'en_US'; return g; });
      });
    }
    return chain(BASES, PATH + loc + '.lang').then(function (got) {
      got.flavor = 'bedrock';
      return got;
    }, function () {
      return chain(BASES, PATH + 'en_US.lang').then(function (g) { g.flavor = 'bedrock'; g.fallbackOf = 'en_US'; return g; });
    });
  }

  /* 兜底：lang/vanilla/zh_CN_items.js 还留着一份简中表，断网首启动时用 (offline fallback for zh_CN) */
  function localFallback(loc) {
    if (loc !== 'zh_CN') return Promise.resolve(null);
    var N = window.MCBE_VANILLA_NAMES;
    if (N && N.zh_CN && N.zh_CN.length) return Promise.resolve(N.zh_CN.slice());
    if (!ROOT) return Promise.resolve(null);
    return new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = ROOT + 'lang/vanilla/zh_CN_items.js';
      s.onload = function () {
        var n2 = window.MCBE_VANILLA_NAMES;
        resolve(n2 && n2.zh_CN && n2.zh_CN.length ? n2.zh_CN.slice() : null);
      };
      s.onerror = function () { resolve(null); };
      document.head.appendChild(s);
    });
  }

  function log(loc, entry) {
    try {
      console.log('[vanilla-lang] ' + loc + ' · ' + (entry.map ? Object.keys(entry.map).length : 0) + ' 键 · ' +
        entry.hit + '/' + entry.arr.length + ' 名 · ' + entry.flavor + ' · ' + entry.src + ' · ' + entry.ms + ' ms');
    } catch (e) {}
  }

  function ensureEn() {
    if (enMap) return Promise.resolve(enMap);
    return cacheGet('en_US', 'bedrock').then(function (rec) {
      if (rec && rec.text) { enMap = parseLang(rec.text); if (enMap) return enMap; }
      return chain(BASES, PATH + 'en_US.lang').then(function (got) {
        cachePut('en_US', 'bedrock', got.text);
        enMap = parseLang(got.text);
        return enMap;
      });
    }).catch(function () { return null; });
  }

  function load(loc) {
    var t0 = Date.now();
    var flavor = JAVA[loc] ? 'java' : 'bedrock';
    return cacheGet(loc, flavor).then(function (rec) {
      if (rec && Date.now() - (rec.at || 0) < MAXAGE) {
        var map = flavor === 'java' ? parseJava(rec.text) : parseLang(rec.text);
        if (map) {
          var hit = { map: map, flavor: flavor, src: 'cache', ms: Date.now() - t0, at: Date.now() };
          if (flavor !== 'java') return buildArray(hit);
          return ensureEn().then(function (en) {
            hit.enMap = en || null;
            hit.src = 'cache+en';
            return buildArray(hit);
          });
        }
      }
      return fetchLang(loc).then(function (got) {
        var m2 = got.flavor === 'java' ? parseJava(got.text) : parseLang(got.text);
        if (!m2) throw new Error('parse');
        cachePut(loc, got.flavor, got.text);
        var src = got.fallbackOf ? 'net(' + got.fallbackOf + ')' : 'net';
        var entry = { map: m2, flavor: got.flavor, src: src, ms: Date.now() - t0, at: Date.now() };
        if (got.flavor !== 'java') return buildArray(entry);
        return ensureEn().then(function (en) {
          entry.enMap = en || null;
          entry.src = src + '+en';
          return buildArray(entry);
        });
      });
    }).catch(function () {
      return localFallback(loc).then(function (arr) {
        if (!arr) return null;
        return { arr: arr, map: null, flavor: 'local', src: 'local', hit: arr.filter(Boolean).length, ms: Date.now() - t0, at: Date.now() };
      });
    }).then(function (entry) {
      if (entry) { publish(loc, entry); log(loc, entry); return entry; }
      return { arr: [], map: null, flavor: 'none', src: 'none', hit: 0, ms: Date.now() - t0, at: Date.now() };
    });
  }

  /* ---------------- 对外接口 (public API) ---------------- */
  function ensureIds() {
    if (idList().length) return Promise.resolve(true);
    if (!ROOT) return Promise.resolve(false);
    return new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = ROOT + 'lang/vanilla/ids.js';
      s.onload = function () { idx = null; resolve(true); };
      s.onerror = function () { resolve(false); };
      document.head.appendChild(s);
    });
  }

  function ready(loc) {
    loc = norm(loc);
    if (mem[loc] && mem[loc].arr && mem[loc].arr.length && mem[loc].src !== 'none') return Promise.resolve(mem[loc]);
    if (pending[loc]) return pending[loc];
    pending[loc] = ensureIds().then(function () { return load(loc); }).then(function (e) {
      delete pending[loc];
      return e;
    }, function (err) {
      delete pending[loc];
      throw err;
    });
    return pending[loc];
  }

  function names(loc) {
    var e = mem[norm(loc)];
    return e && e.arr && e.arr.length && e.src !== 'none' ? e.arr : null;
  }

  function nameOf(raw, loc) {
    var e = mem[norm(loc)];
    if (!e || e.src === 'none') return '';
    var b = baseId(raw);
    var at = idIndex()[b];
    if (at != null && e.arr[at]) return e.arr[at];
    return e.flavor === 'java' ? lookupJava(e, raw) : lookup(e, raw);
  }

  function label(raw, loc) {
    return nameOf(raw, loc) || String(raw == null ? '' : raw);
  }

  function status(loc) {
    var e = mem[norm(loc)];
    if (!e) return { locale: norm(loc), loaded: false, source: '', count: 0, hit: 0, ms: 0, flavor: '' };
    return { locale: norm(loc), loaded: e.src !== 'none', source: e.src, count: e.arr.length, hit: e.hit, ms: e.ms, at: e.at, flavor: e.flavor };
  }

  var rawMem = Object.create(null);     /* loc -> {text, flavor, src}  原样语言文件（给 NBT 键译名、其它 UI 词条用） */

  /* 原始语言文件：NBT 键译名要的是 createWorldScreen.* / options.* 这类 UI 词条，
     不是方块名，所以另给一个"原样文本"接口，调用方自己挑需要的行，命中 IDB 缓存就不走网络。
     (Raw language text for callers that need UI strings such as createWorldScreen.* rather than block names;
      served from the same IndexedDB cache so it costs no extra request.) */
  function raw(loc) {
    loc = norm(loc);
    if (rawMem[loc]) return Promise.resolve(rawMem[loc]);
    var flavor = JAVA[loc] ? 'java' : 'bedrock';
    return cacheGet(loc, flavor).then(function (rec) {
      if (rec && rec.text) {
        rawMem[loc] = { text: rec.text, flavor: flavor, src: 'cache' };
        return rawMem[loc];
      }
      return fetchLang(loc).then(function (got) {
        cachePut(loc, got.flavor, got.text);
        rawMem[loc] = { text: got.text, flavor: got.flavor, src: got.fallbackOf ? 'net(' + got.fallbackOf + ')' : 'net' };
        return rawMem[loc];
      });
    }).catch(function () {
      return null;
    });
  }

  function reset(loc) {
    if (loc) { delete mem[norm(loc)]; delete rawMem[norm(loc)]; }
    else { mem = Object.create(null); rawMem = Object.create(null); }
    return Promise.resolve(true);
  }

  window.MCVanillaLang = {
    __v: V,
    ready: ready,
    names: names,
    nameOf: nameOf,
    raw: raw,
    label: label,
    keyFor: keyFor,
    status: status,
    reset: reset,
    javaLocales: JAVA,
    bases: BASES.slice(),
    parseLang: parseLang,
    parseJava: parseJava
  };
})();
