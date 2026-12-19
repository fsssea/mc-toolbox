/* MC工具箱 · 文字 → 音素（G2P） (MC Toolbox · text -> phonemes (G2P))
 * 每种语言一张配置：字母映射 + 拼读规则 + 重音/声调规则。（* One config per language: letter mapping plus reading rules plus stress/tone rules.）
 * 规则按「最长匹配优先」走词，所以 sch / tch / ian 这类组合不会被拆错。（* Rules walk words longest-match-first so combinations such as sch / tch / ian are never split wrongly.）
 * 不查在线词典，也不需要任何音频：读得对不对只取决于这里的规则。（* No online dictionary and no audio: correctness depends only on the rules here.）
 */
(function (global) {
  'use strict';
  var CORE = global.MCTTS_CORE;
  var PH = CORE.PH;

  var G = { L: {} };

  /*---------- 通用 ---------- (---------- Shared ----------)*/
  function toks(str) {
    var a = [], parts = String(str || '').split(/\s+/);
    for (var i = 0; i < parts.length; i++) if (parts[i]) a.push({ p: parts[i] });
    return a;
  }

  /* 规则：[字面, 输出, 条件] (Rules: [literal, output, condition])
   * 条件：s=只能词首，e=只能词尾，nb=后面不能跟这些字母，na=前面不能是这些字母（* Conditions: s=word start only, e=word end only, nb=must not be followed by these letters, na=must not be preceded by these）
   */
  function compile(cfg) {
    var src = cfg.rules || [];
    var rules = [];
    for (var i = 0; i < src.length; i++) {
      var r = src[i];
      if (r.p) rules.push({ p: r.p, out: r.out, opt: r.opt || {} });
      else rules.push({ p: r[0], out: r[1], opt: r[2] || {} });
    }
    rules.sort(function (a, b) { return b.p.length - a.p.length; });
    var c = {};
    for (var k in cfg) if (k !== 'rules') c[k] = cfg[k];
    c.rules = rules;
    return c;
  }

  function wordLatin(w, cfg) {
    var out = [], i = 0, n = w.length;
    while (i < n) {
      var hit = null;
      for (var k = 0; k < cfg.rules.length; k++) {
        var r = cfg.rules[k];
        if (w.substr(i, r.p.length) !== r.p) continue;
        if (r.opt.s && i !== 0) continue;
        if (r.opt.e && i + r.p.length !== n) continue;
        if (r.opt.nb && r.opt.nb.test(w.substr(i + r.p.length, 3))) continue;
        if (r.opt.na && r.opt.na.test(w.substr(Math.max(0, i - 2), Math.min(2, i)))) continue;
        hit = r; break;
      }
      if (hit) { out = out.concat(toks(hit.out)); i += hit.p.length; continue; }
      var ch = w.charAt(i);
      if (cfg.map && cfg.map[ch] !== undefined) {
        if (cfg.map[ch] === '') { i++; continue; }
        out = out.concat(toks(cfg.map[ch]));
        i++; continue;
      }
      if (cfg.free) { out.push({ p: '?' }); i++; continue; }
      i++;
    }
    return out;
  }

  function isVowel(t) { var d = PH[t.p]; return d && d.t === 'v'; }

  /* 音节切分（粗略：一个元音一组，辅音就近分配） (Syllable splitting (roughly: one vowel per group, consonants attach to the nearest)) */
  function syllables(tokens) {
    var syl = [], cur = [];
    for (var i = 0; i < tokens.length; i++) {
      cur.push(tokens[i]);
      if (isVowel(tokens[i])) {
        // 看后面还有没有元音 (Look for another vowel after this point)
        var j = i + 1, vFound = false;
        while (j < tokens.length && !isVowel(tokens[j])) j++;
        if (j < tokens.length) vFound = true;
        if (vFound) { syl.push(cur); cur = []; }
      }
    }
    if (cur.length) syl.push(cur);
    return syl;
  }

  function markStress(tokens, idx) {
    if (idx < 0) return;
    var syl = syllables(tokens);
    if (!syl.length) return;
    var s = syl[Math.min(idx, syl.length - 1)];
    for (var i = 0; i < s.length; i++) {
      if (isVowel(s[i])) { s[i].s = 1; break; }
    }
  }

  /* 两个音节以上的位置：从词尾数 (Positions with two or more syllables: count from the end of the word) */
  function stressFromEnd(tokens, back) {
    var syl = syllables(tokens);
    if (!syl.length) return;
    markStress(tokens, syl.length - 1 - Math.min(back, syl.length - 1));
  }

  function add(langs) {
    for (var k in langs) if (langs.hasOwnProperty(k)) G.L[k] = compile(langs[k]);
  }

  /* 默认数字读法（各国自有词，缺省回退英文） (Default number readings (each language has its own words, English as fallback)) */
  var EN_DIGIT = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

  function readNumber(str, cfg) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charAt(i);
      if (c >= '0' && c <= '9') {
        var words = (cfg.digits || EN_DIGIT)[+c];
        out = out.concat(G.transcribeWord(words, cfg.code));
      } else if (c === '.' || c === ',') {
        out.push({ p: 'PAUSE', ms: 40 });
      } else if (c === '%') {
        out = out.concat(transcribeWord((cfg.percent || 'percent'), cfg.code));
      }
    }
    return out;
  }

  G.transcribeWord = function (w, code) {
    var cfg = G.L[code] || G.L.en_US;
    if (!w) return [];
    var r;
    if (/^[0-9.,%]+$/.test(w)) r = readNumber(w, cfg);
    else if (cfg.word) r = cfg.word(w, cfg) || [];
    else r = wordLatin(w.toLowerCase(), cfg);
    return normTokens(r);
  };

  /* 把"复合 token"拆成单音素：鼻化元音、滑音组合、未知符号都兜住，避免整段被丢掉 (Split "compound tokens" into single phonemes: nasal vowels, glide combinations and unknown symbols are all covered so nothing is dropped) */
  function normTokens(t) {
    var out = [], i, k, x, p, parts;
    for (i = 0; i < t.length; i++) {
      x = t[i]; p = x.p;
      if (!p) continue;
      if (p === 'GAP' || p === 'PAUSE' || p === 'GEM') { out.push(x); continue; }
      if (p.indexOf(' ') > 0) {
        parts = p.split(' ');
        for (k = 0; k < parts.length; k++) if (CORE.PH[parts[k]]) out.push({ p: parts[k], s: x.s, tone: x.tone });
        continue;
      }
      if (CORE.PH[p]) { out.push(x); continue; }
      if (p.charAt(p.length - 1) === '~') {          // 鼻化元音 (Nasal vowels)
        var b = p.slice(0, -1);
        if (CORE.PH[b]) { out.push({ p: b, s: x.s, tone: x.tone }); out.push({ p: 'N' }); continue; }
      }
      if (p === '?') { out.push({ p: '@', s: x.s, tone: x.tone }); continue; }
      // 贪心拆：两个已知音素拼在一起（je / wa / ai …） (Greedy split: two known phonemes joined (je / wa / ai ...))
      var done = [], pos = 0, okAll = true;
      while (pos < p.length) {
        var hit = null;
        if (pos + 2 <= p.length && CORE.PH[p.substr(pos, 2)] && p.substr(pos, 2) !== 'N' + '') hit = p.substr(pos, 2);
        if (!hit && CORE.PH[p.charAt(pos)]) hit = p.charAt(pos);
        if (!hit) { okAll = false; break; }
        done.push(hit); pos += hit.length;
      }
      if (okAll && done.length) { for (k = 0; k < done.length; k++) out.push({ p: done[k], s: x.s, tone: x.tone }); }
    }
    return out;
  }
  G.normTokens = normTokens;

  /* 一句话 → 音素 token 流（含停顿） (A sentence -> a stream of phoneme tokens (including pauses)) */
  G.transcribe = function (text, code) {
    var cfg = G.L[code] || G.L.en_US;
    text = String(text || '').replace(/\r/g, '');
    // 统一空白、去掉控制字符 (Normalise whitespace and strip control characters)
    text = text.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ');
    var out = [];
    var buf = '';
    function flush() {
      if (!buf) return;
      var t = G.transcribeWord(buf, code);
      if (t.length) {
        if (cfg.post) cfg.post(t, buf);
        out = out.concat(t);
      }
      buf = '';
    }
    for (var i = 0; i < text.length; i++) {
      var c = text.charAt(i);
      if (/[A-Za-z0-9À-ÿ\u0100-\u024F\u1E00-\u1EFF\u0400-\u04FF\u0370-\u03FF\u0590-\u05FF\u0600-\u06FF\u0900-\u097F\u0E00-\u0E7F\uAC00-\uD7AF\u3040-\u30FF\u4E00-\u9FFF.,%'’\-–—]/.test(c)) {
        if (/[.,%]/.test(c)) flush();
        buf += c;
        if (/[.,%]/.test(c)) flush();
      } else {
        flush();
        if (/[!?;:…]/.test(c)) out.push({ p: 'PAUSE', ms: 240 });
        else if (/[，、,;：]/.test(c)) out.push({ p: 'PAUSE', ms: 120 });
        else if (/\n/.test(c)) out.push({ p: 'PAUSE', ms: 220 });
        else if (c === ' ') out.push({ p: 'GAP', ms: 0 });
      }
    }
    flush();
    return out;
  };

  G.add = add;
  G.isVowel = isVowel;
  G.syllables = syllables;
  G.markStress = markStress;
  G.stressFromEnd = stressFromEnd;
  G.EN_DIGIT = EN_DIGIT;

  global.MCTTS_G2P = G;

  /* =====================================================================
   * 拉丁字母语言（* Latin-script languages）
   * ===================================================================== */
  var BASE_MAP = {
    a: 'a', b: 'b', c: 'k', d: 'd', e: 'e', f: 'f', g: 'g', h: 'h', i: 'i', j: 'j',
    k: 'k', l: 'l', m: 'm', n: 'n', o: 'o', p: 'p', q: 'k', r: 'r', s: 's', t: 't',
    u: 'u', v: 'v', w: 'w', x: 'k s', y: 'i', z: 'z'
  };
  function M(extra) {
    var o = {}, k;
    for (k in BASE_MAP) o[k] = BASE_MAP[k];
    for (k in extra) o[k] = extra[k];
    return o;
  }

  /* ---- 英语 ---- (---- English ----) */
  var EN_EXCEPT = {
    the: 'D @', a: '@', an: 'a n', of: '@ v', to: 't u', is: 'i z', are: 'a r', was: 'w U z',
    were: 'w @ r', have: 'h ae v', has: 'h ae z', had: 'h ae d', do: 'd u', does: 'd U z',
    done: 'd U n', said: 's E d', says: 's E z', one: 'w U n', two: 't u', four: 'f O r',
    five: 'f a i v', eight: 'e i t', nine: 'n a i n', zero: 'z i r o', new: 'n u', use: 'j u z',
    used: 'j u z d', only: 'o n l i', other: 'U D @ r', some: 's U m', come: 'k U m',
    give: 'g I v', live: 'l I v', love: 'l U v', move: 'm u v', gone: 'g O n', been: 'b i n',
    would: 'w U d', could: 'k U d', should: 'S U d', their: 'D E r', there: 'D E r',
    where: 'w E r', here: 'h i r', what: 'w U t', who: 'h u', how: 'h a U', why: 'w a i',
    when: 'w E n', which: 'w I C', this: 'D I s', that: 'D ae t', these: 'D i z', those: 'D o z',
    my: 'm a i', your: 'j O r', our: 'a U r', all: 'O l', small: 's m O l', large: 'l a r J',
    version: 'v @ r Z @ n', update: 'U p d e i t', fix: 'f I k s', add: 'ae d', list: 'l I s t',
    log: 'l O g', text: 't E k s t', voice: 'v O i s', offline: 'O f l a i n', support: 's @ p O r t',
    language: 'l ae N g w I J', chinese: 'C a i n i z', english: 'I N g l I S', japanese: 'J ae p @ n i z',
    korean: 'k @ r i @ n', button: 'b U t @ n', audio: 'O d i o', sound: 's a U n d', speech: 's p i C',
    generate: 'J E n @ r e i t', generated: 'J E n @ r e i t I d', read: 'r i d', reads: 'r i d z',
    reading: 'r i d I N', file: 'f a i l', files: 'f a i l z', size: 's a i z', small2: 's m O l',
    install: 'I n s t O l', package: 'p ae k I J', window: 'w I n d o', windows: 'w I n d o z',
    linux: 'l I n U k s', android: 'ae n d r O i d', mobile: 'm o b a i l', desktop: 'd E s k t O p',
    offline2: 'O f l a i n', network: 'n E t w @ r k', internet: 'I n t @ r n E t', download: 'd a U n l o U d',
    build: 'b I l d', release: 'r i l i s', engine: 'E n J I n', speech2: 's p i C', synth: 's I n T',
    synthesizer: 's I n T @ s a i z @ r', timer: 't a i m @ r', start: 's t a r t', stop: 's t O p',
    play: 'p l e i', pause: 'p O z', resume: 'r i z u m', voice2: 'v O i s', same: 's e i m',
    every: 'E v r i', always: 'O l w e i z', once: 'w U n s', again: 'a g E n', because: 'b I k O z',
    through: 'T r u', though: 'D o', enough: 'I n U f', people: 'p i p @ l', little: 'l I t @ l',
    system: 's I s t @ m', data: 'd e i t @', button2: 'b U t @ n', click: 'k l I k', open: 'o p @ n'
  };

  function enWord(w, cfg) {
    var ex = EN_EXCEPT[w];
    if (ex) return toks(ex);
    w = w.toLowerCase();
    if (w === '') return [];
    var t = wordLatin(w, cfg);
    // 词尾 e 通常不发音（前面还有元音时） (A final e is usually silent (when a vowel precedes it))
    var n = t.length;
    if (n >= 3 && t[n - 1].p === 'e' && !isVowel(t[n - 2]) === false) {
      // 以「辅音 + e」结尾 → 去掉 e (Ending in "consonant + e" -> drop the e)
    }
    return t;
  }

  var EN_MAP = M({
    'à': 'a', 'á': 'a', 'â': 'a', 'ä': 'a', 'å': 'O', 'æ': 'ae', 'ç': 's', 'é': 'e', 'è': 'E',
    'ê': 'e', 'ë': 'e', 'î': 'i', 'ï': 'i', 'ô': 'o', 'ö': 'o', 'ù': 'u', 'û': 'u', 'ü': 'u',
    'ñ': 'n', 'ß': 's', "'": '', '’': '', '-': '', '–': '', '—': ''
  });

  var EN_RULES = [
    ['tion', 'S @ n'], ['sion', 'Z @ n'], ['cious', 'S @ s'], ['tious', 'S @ s'],
    ['ought', 'O t'], ['ough', 'o'], ['augh', 'O'],
    ['igh', 'a i'], ['eigh', 'e i'], ['ai', 'e i'], ['ay', 'e i'], ['ei', 'e i'], ['ey', 'e i'],
    ['oa', 'o'], ['oo', 'u'], ['ou', 'a U'], ['ow', 'a U'], ['oi', 'O i'], ['oy', 'O i'],
    ['au', 'O'], ['aw', 'O'], ['ea', 'i'], ['ee', 'i'], ['ie', 'i'], ['ue', 'u'], ['ew', 'u'],
    ['ch', 'C'], ['sh', 'S'], ['th', 'T'], ['ph', 'f'], ['wh', 'w'], ['ck', 'k'], ['ng', 'N'],
    ['qu', 'k w'], ['kn', 'n', { s: 1 }], ['wr', 'r', { s: 1 }], ['gh', ''],
    ['ss', 's'], ['tt', 't'], ['dd', 'd'], ['ll', 'l'], ['mm', 'm'], ['nn', 'n'], ['ff', 'f'], ['pp', 'p'], ['rr', 'r'],
    ['c', 's', { nb: /[eiy]/ }], ['c', 'k'],
    ['g', 'J', { nb: /[eiy]/ }], ['g', 'g'],
    ['x', 'k s'], ['j', 'J'], ['y', 'i'],
    ['s', 'z', { na: /[aeiou]/ }],
    ['ar', 'a r'], ['or', 'O r'], ['er', 'er'], ['ir', 'er'], ['ur', 'er'],
    ['a', 'ae'], ['e', 'e'], ['i', 'I'], ['o', 'o'], ['u', 'U']
  ];

  add({
    en_US: { code: 'en_US', map: EN_MAP, rules: EN_RULES, word: enWord, free: 1,
      post: function (t) { if (t.length <= 2) markStress(t, 0); }, digits: EN_DIGIT },
    en_GB: { code: 'en_GB', map: EN_MAP, rules: EN_RULES, word: enWord, free: 1,
      post: function (t) { if (t.length <= 2) markStress(t, 0); }, digits: EN_DIGIT }
  });

  /* ---- 德语 ---- (---- German ----) */
  add({
    de_DE: {
      code: 'de_DE', free: 1,
      map: M({
        'ä': 'E', 'ö': 'oe', 'ü': 'y', 'ß': 's', 'é': 'e', 'è': 'E', 'ê': 'e',
        'à': 'a', 'á': 'a', 'ó': 'o', 'ú': 'u', 'ç': 's', 'ñ': 'n',
        "'": '', '’': '', '-': ''
      }),
      rules: [
        ['tsch', 'C'], ['sch', 'S'], ['chs', 'k s'], ['ch', 'x'], ['ck', 'k'], ['ph', 'f'],
        ['qu', 'k v'], ['sp', 'S p', { s: 1 }], ['st', 'S t', { s: 1 }],
        ['ei', 'a i'], ['ai', 'a i'], ['eu', 'O i'], ['äu', 'O i'], ['ie', 'i'], ['au', 'a u'],
        ['aa', 'a'], ['ee', 'e'], ['oo', 'o'], ['äh', 'E'], ['eh', 'e'], ['oh', 'o'], ['uh', 'u'],
        ['tz', 'ts'], ['zz', 'ts'], ['ss', 's'], ['sz', 's'],
        ['v', 'f'], ['w', 'v'], ['z', 'ts'], ['j', 'j'], ['y', 'y'], ['r', 'r'],
        ['er', '@', { e: 1 }], ['en', '@ n', { e: 1 }], ['el', '@ l', { e: 1 }],
        ['e', 'e'], ['i', 'i'], ['o', 'o'], ['u', 'u'], ['a', 'a'],
        ['b', 'p', { e: 1 }], ['d', 't', { e: 1 }], ['g', 'k', { e: 1 }]
      ],
      post: function (t) { stressFromEnd(t, 1); },
      digits: ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun'],
      percent: 'prozent'
    }
  });

  /* ---- 法语 ---- (---- French ----) */
  add({
    fr_FR: {
      code: 'fr_FR', free: 1,
      map: M({
        'à': 'a', 'â': 'a', 'ä': 'a', 'é': 'e', 'è': 'E', 'ê': 'E', 'ë': 'e', 'î': 'i', 'ï': 'i',
        'ô': 'o', 'ö': 'o', 'ù': 'u', 'û': 'y', 'ü': 'y', 'ÿ': 'i', 'ç': 's', 'œ': 'oe', 'æ': 'e',
        "'": '', '’': '', '-': ''
      }),
      rules: [
        ['eaux', 'o'], ['eau', 'o'], ['ill', 'j'], ['gn', 'Y'], ['ph', 'f'], ['ch', 'S'],
        ['qu', 'k'], ['ou', 'u'], ['oi', 'w a'], ['au', 'o'], ['ai', 'E'], ['ei', 'E'],
        ['eu', 'oe'], ['œu', 'oe'], ['on', 'O~'], ['om', 'O~'], ['an', 'a~'], ['am', 'a~'],
        ['in', 'E~'], ['im', 'E~'], ['ain', 'E~'], ['ein', 'E~'], ['un', 'oe~'], ['um', 'oe~'],
        ['ien', 'j E~'], ['tion', 's j O~'], ['ss', 's'], ['tt', 't'], ['mm', 'm'], ['nn', 'n'],
        ['ll', 'l'], ['rr', 'r'], ['cc', 'k'], ['ff', 'f'], ['pp', 'p'],
        ['s', 'z', { na: /[aeiouy]/ }],
        ['e', '', { e: 1 }], ['s', '', { e: 1 }], ['t', '', { e: 1 }], ['d', '', { e: 1 }],
        ['x', '', { e: 1 }], ['z', '', { e: 1 }], ['p', '', { e: 1 }], ['g', '', { e: 1 }],
        ['ent', '', { e: 1 }],
        ['j', 'Z'], ['y', 'j'], ['h', ''], ['r', 'r'],
        ['a', 'a'], ['i', 'i'], ['o', 'o'], ['u', 'y']
      ],
      post: function (t) { stressFromEnd(t, 0); },
      digits: ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf'],
      percent: 'pour cent'
    }
  });

  /* ---- 西班牙语 / 拉美 ---- (---- Spanish / Latin American ----) */
  var ES_CFG = {
    code: 'es_ES', free: 1,
    map: M({
      'á': 'a', 'é': 'e', 'í': 'i', 'ó': 'o', 'ú': 'u', 'ü': 'u', 'ñ': 'n', 'ç': 's',
      "'": '', '’': '', '-': ''
    }),
    rules: [
      ['ch', 'C'], ['ll', 'j'], ['rr', 'rr'], ['qu', 'k'], ['gu', 'g w'],
      ['ñ', 'Y'], ['j', 'x'], ['h', ''], ['v', 'b'], ['z', 's'], ['y', 'i'],
      ['ce', 's e'], ['ci', 's i'], ['ge', 'x e'], ['gi', 'x i'],
      ['a', 'a'], ['e', 'e'], ['i', 'i'], ['o', 'o'], ['u', 'u']
    ],
    post: function (t) { stressFromEnd(t, 1); },
    digits: ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'],
    percent: 'por ciento'
  };
  add({ es_ES: ES_CFG, es_MX: ES_CFG });

  /* ---- 葡萄牙语 ---- (---- Portuguese ----) */
  add({
    pt_BR: {
      code: 'pt_BR', free: 1,
      map: M({
        'á': 'a', 'â': 'a', 'ã': 'a~', 'à': 'a', 'é': 'e', 'ê': 'e', 'í': 'i', 'ó': 'o', 'ô': 'o',
        'õ': 'o~', 'ú': 'u', 'ü': 'u', 'ç': 's', "'": '', '’': '', '-': ''
      }),
      rules: [
        ['ão', 'a~ u~'], ['ãe', 'a~ i'], ['nh', 'Y'], ['lh', 'L'], ['ch', 'S'], ['rr', 'r'],
        ['qu', 'k'], ['gu', 'g'], ['ss', 's'], ['x', 'S'], ['z', 'z'],
        ['s', 'S', { e: 1 }], ['s', 'z', { na: /[aeiou]/ }],
        ['e', 'i', { e: 1 }], ['o', 'u', { e: 1 }],
        ['j', 'Z'], ['h', ''], ['y', 'i'],
        ['a', 'a'], ['e', 'e'], ['i', 'i'], ['o', 'o'], ['u', 'u']
      ],
      post: function (t) { stressFromEnd(t, 1); },
      digits: ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'],
      percent: 'por cento'
    },
    pt_PT: {
      code: 'pt_PT', free: 1,
      map: M({
        'á': 'a', 'â': 'a', 'ã': 'a~', 'à': 'a', 'é': 'e', 'ê': 'e', 'í': 'i', 'ó': 'o', 'ô': 'o',
        'õ': 'o~', 'ú': 'u', 'ç': 's', "'": '', '’': '', '-': ''
      }),
      rules: [
        ['ão', 'a~ u~'], ['nh', 'Y'], ['lh', 'L'], ['ch', 'S'], ['rr', 'r'], ['qu', 'k'],
        ['s', 'S', { e: 1 }], ['s', 'z', { na: /[aeiou]/ }],
        ['e', '@', { e: 1 }], ['o', 'u', { e: 1 }],
        ['x', 'S'], ['j', 'Z'], ['h', ''], ['y', 'i'],
        ['a', 'a'], ['e', 'e'], ['i', 'i'], ['o', 'o'], ['u', 'u']
      ],
      post: function (t) { stressFromEnd(t, 1); },
      digits: ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'],
      percent: 'por cento'
    }
  });

  /* ---- 意大利语 ---- (---- Italian ----) */
  add({
    it_IT: {
      code: 'it_IT', free: 1,
      map: M({
        'à': 'a', 'è': 'E', 'é': 'e', 'ì': 'i', 'í': 'i', 'ò': 'O', 'ó': 'o', 'ù': 'u', 'ú': 'u',
        "'": '', '’': '', '-': ''
      }),
      rules: [
        ['gli', 'L j'], ['gn', 'Y'], ['sc', 'S', { nb: /[ei]/ }], ['ch', 'k'], ['gh', 'g'],
        ['ci', 'C', { nb: /[aeou]/ }], ['gi', 'J', { nb: /[aeou]/ }],
        ['qu', 'k w'], ['zz', 'ts'], ['z', 'ts'], ['h', ''],
        ['c', 'k'], ['g', 'g'], ['j', 'j'], ['y', 'i'],
        ['a', 'a'], ['e', 'e'], ['i', 'i'], ['o', 'o'], ['u', 'u']
      ],
      post: function (t) { stressFromEnd(t, 1); },
      digits: ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove'],
      percent: 'per cento'
    }
  });

  /* ---- 荷兰语 ---- (---- Dutch ----) */
  add({
    nl_NL: {
      code: 'nl_NL', free: 1,
      map: M({
        'é': 'e', 'è': 'E', 'ë': 'e', 'ï': 'i', 'ö': 'o', 'ü': 'y', 'á': 'a',
        "'": '', '’': '', '-': ''
      }),
      rules: [
        ['sch', 's x'], ['ij', 'E i'], ['ei', 'E i'], ['ou', 'a u'], ['au', 'a u'], ['ui', 'oe y'],
        ['oe', 'u'], ['aa', 'a'], ['ee', 'e'], ['oo', 'o'], ['uu', 'y'], ['ie', 'i'],
        ['ch', 'x'], ['g', 'x'], ['j', 'j'], ['w', 'v'], ['v', 'f'], ['z', 's'],
        ['a', 'a'], ['e', 'e'], ['i', 'i'], ['o', 'o'], ['u', 'y']
      ],
      post: function (t) { stressFromEnd(t, 1); },
      digits: ['nul', 'een', 'twee', 'drie', 'vier', 'vijf', 'zes', 'zeven', 'acht', 'negen'],
      percent: 'procent'
    }
  });

  /* ---- 瑞典语 ---- (---- Swedish ----) */
  add({
    sv_SE: {
      code: 'sv_SE', free: 1,
      map: M({
        'å': 'o', 'ä': 'E', 'ö': 'oe', 'é': 'e', "'": '', '’': '', '-': ''
      }),
      rules: [
        ['skj', 'S'], ['stj', 'S'], ['sj', 'S'], ['tj', 'S'], ['kj', 'S'],
        ['sk', 'S', { nb: /[eiyäö]/ }], ['k', 'S', { nb: /[eiyäö]/ }],
        ['g', 'j', { nb: /[eiyäö]/ }], ['j', 'j'],
        ['ck', 'k'], ['ss', 's'], ['tt', 't'],
        ['a', 'a'], ['e', 'e'], ['i', 'i'], ['o', 'o'], ['u', 'u'], ['y', 'y']
      ],
      post: function (t) { markStress(t, 0); },
      digits: ['noll', 'ett', 'två', 'tre', 'fyra', 'fem', 'sex', 'sju', 'åtta', 'nio'],
      percent: 'procent'
    }
  });

  /* ---- 丹麦语 ---- (---- Danish ----) */
  add({
    da_DK: {
      code: 'da_DK', free: 1,
      map: M({ 'å': 'o', 'æ': 'ae', 'ø': 'oe', 'é': 'e', "'": '', '’': '', '-': '' }),
      rules: [
        ['kje', 'S'], ['kj', 'S'], ['gj', 'j'], ['sj', 'S'], ['ch', 'S'], ['ng', 'N'],
        ['ød', 'oe D'], ['ld', 'l'], ['nd', 'n'],
        ['a', 'a'], ['b', 'b'], ['d', 'd'], ['e', 'e'], ['f', 'f'], ['g', 'g'], ['i', 'i'],
        ['o', 'o'], ['u', 'u'], ['y', 'y']
      ],
      post: function (t) { markStress(t, 0); },
      digits: ['nul', 'en', 'to', 'tre', 'fire', 'fem', 'seks', 'syv', 'otte', 'ni'],
      percent: 'procent'
    }
  });

  /* ---- 挪威语 ---- (---- Norwegian ----) */
  add({
    nb_NO: {
      code: 'nb_NO', free: 1,
      map: M({ 'å': 'o', 'æ': 'ae', 'ø': 'oe', 'é': 'e', "'": '', '’': '', '-': '' }),
      rules: [
        ['skj', 'S'], ['sj', 'S'], ['kj', 'S'], ['gj', 'j'], ['ng', 'N'],
        ['sk', 'S', { nb: /[eiyøæ]/ }], ['k', 'S', { nb: /[eiyøæ]/ }],
        ['a', 'a'], ['e', 'e'], ['i', 'i'], ['o', 'o'], ['u', 'u'], ['y', 'y']
      ],
      post: function (t) { markStress(t, 0); },
      digits: ['null', 'en', 'to', 'tre', 'fire', 'fem', 'seks', 'sju', 'åtte', 'ni'],
      percent: 'prosent'
    }
  });

  /* ---- 芬兰语 ---- (---- Finnish ----) */
  add({
    fi_FI: {
      code: 'fi_FI', free: 1,
      map: M({ 'ä': 'ae', 'ö': 'oe', 'é': 'e', "'": '', '’': '', '-': '' }),
      rules: [
        ['á', 'a'], ['š', 'S'], ['ž', 'Z']
      ],
      post: function (t) { markStress(t, 0); },
      digits: ['nolla', 'yksi', 'kaksi', 'kolme', 'neljä', 'viisi', 'kuusi', 'seitsemän', 'kahdeksan', 'yhdeksän'],
      percent: 'prosenttia'
    }
  });

  /* ---- 波兰语 ---- (---- Polish ----) */
  add({
    pl_PL: {
      code: 'pl_PL', free: 1,
      map: M({
        'ą': 'o~', 'ę': 'e~', 'ł': 'w', 'ś': 'S', 'ć': 'tc', 'ź': 'Z', 'ż': 'Z', 'ó': 'u', 'ń': 'Y',
        "'": '', '’': '', '-': ''
      }),
      rules: [
        ['sz', 'S'], ['cz', 'C'], ['rz', 'Z'], ['ch', 'x'], ['dz', 'dz'], ['dź', 'dj'],
        ['ci', 'tc i'], ['si', 'S i'], ['zi', 'Z i'], ['ni', 'Y i'],
        ['b', 'p', { e: 1 }], ['d', 't', { e: 1 }], ['g', 'k', { e: 1 }], ['w', 'f', { e: 1 }],
        ['z', 's', { e: 1 }],
        ['j', 'j'], ['y', 'ii'], ['i', 'i'],
        ['a', 'a'], ['e', 'e'], ['o', 'o'], ['u', 'u']
      ],
      post: function (t) { stressFromEnd(t, 1); },
      digits: ['zero', 'jeden', 'dwa', 'trzy', 'cztery', 'pięć', 'sześć', 'siedem', 'osiem', 'dziewięć'],
      percent: 'procent'
    }
  });

  /* ---- 捷克语 ---- (---- Czech ----) */
  add({
    cs_CZ: {
      code: 'cs_CZ', free: 1,
      map: M({
        'á': 'a', 'é': 'e', 'í': 'i', 'ó': 'o', 'ú': 'u', 'ů': 'u', 'ý': 'i', 'š': 'S', 'ž': 'Z',
        'č': 'C', 'ř': 'r Z', 'ě': 'j e', 'ň': 'Y', 'ď': 'dj', 'ť': 'tc',
        "'": '', '’': '', '-': ''
      }),
      rules: [
        ['ch', 'x'], ['ou', 'o u'],
        ['b', 'p', { e: 1 }], ['d', 't', { e: 1 }], ['g', 'k', { e: 1 }], ['v', 'f', { e: 1 }],
        ['z', 's', { e: 1 }], ['h', 'x', { e: 1 }],
        ['j', 'j'], ['y', 'i'],
        ['a', 'a'], ['e', 'e'], ['i', 'i'], ['o', 'o'], ['u', 'u']
      ],
      post: function (t) { markStress(t, 0); },
      digits: ['nula', 'jedna', 'dva', 'tři', 'čtyři', 'pět', 'šest', 'sedm', 'osm', 'devět'],
      percent: 'procent'
    }
  });

  /* ---- 匈牙利语 ---- (---- Hungarian ----) */
  add({
    hu_HU: {
      code: 'hu_HU', free: 1,
      map: M({
        'á': 'a', 'é': 'e', 'í': 'i', 'ó': 'o', 'ö': 'oe', 'ő': 'oe', 'ú': 'u', 'ü': 'y', 'ű': 'y',
        "'": '', '’': '', '-': ''
      }),
      rules: [
        ['sz', 's'], ['zs', 'Z'], ['cs', 'C'], ['gy', 'dj'], ['ny', 'Y'], ['ty', 'tc'], ['ly', 'j'],
        ['s', 'S'], ['c', 'ts'], ['z', 'z'], ['j', 'j'], ['h', 'h'],
        ['a', 'a'], ['e', 'e'], ['i', 'i'], ['o', 'o'], ['u', 'u']
      ],
      post: function (t) { markStress(t, 0); },
      digits: ['nulla', 'egy', 'kettő', 'három', 'négy', 'öt', 'hat', 'hét', 'nyolc', 'kilenc'],
      percent: 'százalék'
    }
  });

  /* ---- 罗马尼亚语 ---- (---- Romanian ----) */
  add({
    ro_RO: {
      code: 'ro_RO', free: 1,
      map: M({
        'ă': '@', 'â': 'ii', 'î': 'ii', 'ș': 'S', 'ş': 'S', 'ț': 'ts', 'ţ': 'ts',
        "'": '', '’': '', '-': ''
      }),
      rules: [
        ['ce', 'C e', { nb: /[aou]/ }], ['ci', 'C i', { nb: /[aou]/ }],
        ['ge', 'J e'], ['gi', 'J i'], ['ch', 'k'], ['gh', 'g'],
        ['ea', 'e a'], ['oa', 'o a'], ['iu', 'j u'],
        ['j', 'Z'], ['y', 'i'],
        ['a', 'a'], ['e', 'e'], ['i', 'i'], ['o', 'o'], ['u', 'u']
      ],
      post: function (t) { stressFromEnd(t, 1); },
      digits: ['zero', 'unu', 'doi', 'trei', 'patru', 'cinci', 'șase', 'șapte', 'opt', 'nouă'],
      percent: 'la sută'
    }
  });

  /* ---- 土耳其语 ---- (---- Turkish ----) */
  add({
    tr_TR: {
      code: 'tr_TR', free: 1,
      map: M({
        'ç': 'C', 'ğ': 'G', 'ı': 'ii', 'ö': 'oe', 'ş': 'S', 'ü': 'y', 'â': 'a', 'î': 'i', 'û': 'u',
        "'": '', '’': '', '-': ''
      }),
      rules: [
        ['ğ', ''], ['j', 'Z'], ['y', 'j'],
        ['a', 'a'], ['e', 'e'], ['i', 'i'], ['o', 'o'], ['u', 'u']
      ],
      post: function (t) { markStress(t, 0); },
      digits: ['sıfır', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'],
      percent: 'yüzde'
    }
  });

  /* ---- 印尼语 ---- (---- Indonesian ----) */
  add({
    id_ID: {
      code: 'id_ID', free: 1,
      map: M({ 'é': 'e', 'è': 'E', "'": '', '’': '', '-': '' }),
      rules: [
        ['ng', 'N'], ['ny', 'Y'], ['sy', 'S'], ['kh', 'x'], ['c', 'C'], ['j', 'J'],
        ['y', 'j'], ['v', 'f'], ['z', 'z'], ['q', 'k'],
        ['a', 'a'], ['e', 'e'], ['i', 'i'], ['o', 'o'], ['u', 'u']
      ],
      post: function (t) { stressFromEnd(t, 1); },
      digits: ['nol', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan'],
      percent: 'persen'
    }
  });

  /* ---- 越南语（NFD 拆声调，声调挂到主元音） ---- (---- Vietnamese (NFD-decomposed tones, tone attached to the main vowel) ----) */
  var VI_TONES = { 0x301: 1, 0x300: 2, 0x309: 3, 0x303: 4, 0x323: 5 };
  var VI_DICT = {
    /* 辅音（长匹配优先） (Consonants (longest match first)) */
    nh: 'Y', ng: 'N', ch: 'C', gh: 'g', kh: 'x', ph: 'f', th: 'th', tr: 'tc', gi: 'z', qu: 'k w',
    /* 元音簇 (Vowel clusters) */
    'ươ': 'y oe', 'uô': 'u o', 'iê': 'i e', 'yê': 'i e', 'oă': 'w A', 'oa': 'w a', 'oe': 'w E',
    'uy': 'w i', 'ai': 'a i', 'ao': 'a u', 'au': 'a i', 'ay': 'a i', 'âu': '@ u', 'ây': '@ i',
    'eo': 'E u', 'êu': 'e u', 'iu': 'i u', 'oi': 'O i', 'ôi': 'o i', 'ơi': 'oe i',
    'ui': 'u i', 'ưi': 'y i', 'ưu': 'y u', 'ia': 'i a', 'ua': 'u a', 'ưa': 'y a',
    /* 单元音 (Monophthongs) */
    'ơ': 'oe', 'ư': 'y', 'ă': 'A', 'â': '@', 'ê': 'e', 'ô': 'o',
    a: 'a', e: 'E', i: 'i', o: 'O', u: 'u', y: 'i',
    /* 单辅音 (Single consonants) */
    b: 'b', c: 'k', d: 'z', g: 'g', h: 'h', k: 'k', l: 'l', m: 'm', n: 'n', p: 'p',
    r: 'r', s: 'S', t: 't', v: 'v', x: 's'
  };
  var VI_KEYS = Object.keys(VI_DICT).sort(function (a, b) { return b.length - a.length; });

  function viWord(w) {
    var s = (w && w.normalize) ? w.normalize('NFD') : w;
    var tone = 0, base = '';
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i), ch = s.charAt(i);
      if (code >= 0x300 && code <= 0x36F) {
        if (VI_TONES[code]) tone = VI_TONES[code];
        else if (code === 0x306) base = base.slice(0, -1) + 'ă';
        else if (code === 0x302) { var l2 = base.slice(-1); base = base.slice(0, -1) + (l2 === 'a' ? 'â' : l2 === 'e' ? 'ê' : 'ô'); }
        else if (code === 0x31B) { var l1 = base.slice(-1); base = base.slice(0, -1) + (l1 === 'o' ? 'ơ' : 'ư'); }
        continue;
      }
      if (ch === 'đ' || ch === 'Đ') base += 'd';
      else base += ch.toLowerCase();
    }
    var t = [], pos = 0;
    while (pos < base.length) {
      var hit = null;
      for (var k = 0; k < VI_KEYS.length; k++) {
        var key = VI_KEYS[k];
        if (base.substr(pos, key.length) === key) { hit = VI_DICT[key]; pos += key.length; break; }
      }
      if (!hit) { pos++; continue; }
      var parts = hit.split(' ');
      for (var j = 0; j < parts.length; j++) t.push({ p: parts[j] });
    }
    if (tone) for (var q = t.length - 1; q >= 0; q--) if (isVowel(t[q])) { t[q].tone = tone; break; }
    return t;
  }

  add({
    vi_VN: {
      code: 'vi_VN', free: 1, map: {}, rules: [],
      word: viWord,
      digits: ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'],
      percent: 'phần trăm'
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
