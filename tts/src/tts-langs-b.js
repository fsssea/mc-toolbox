/* MC工具箱 · 非拉丁文字的语言：西里尔、希腊、阿拉伯、希伯来、天城文、泰文、谚文、假名/汉字 (MC Toolbox · non-Latin scripts: Cyrillic, Greek, Arabic, Hebrew, Devanagari, Thai, Hangul, kana/kanji) */
(function (global) {
  'use strict';
  var G = global.MCTTS_G2P, CORE = global.MCTTS_CORE, PH = CORE.PH;

  function toks(s) { var a = [], p = String(s || '').split(/\s+/); for (var i = 0; i < p.length; i++) if (p[i]) a.push({ p: p[i] }); return a; }
  function isV(t) { var d = PH[t.p]; return d && d.t === 'v'; }

  /* ---------------- 西里尔 ---------------- (---------------- Cyrillic ----------------) */
  var CYR_COMMON = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'je', 'ё': 'jo', 'ж': 'Z', 'з': 'z',
    'и': 'i', 'й': 'j', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r',
    'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'x', 'ц': 'ts', 'ч': 'C', 'ш': 'S', 'щ': 'S',
    'ъ': '', 'ы': 'ii', 'ь': '', 'э': 'E', 'ю': 'ju', 'я': 'ja'
  };

  function cyrWord(w, cfg) {
    var t = [], map = cfg.map;
    w = w.toLowerCase();
    for (var i = 0; i < w.length; i++) {
      var c = w.charAt(i);
      if (map[c] !== undefined) {
        if (map[c] === '') continue;
        t = t.concat(toks(map[c]));
      } else {
        // 拉丁字母或数字混排：交给配置的处理 (Mixed Latin letters or digits: handed to the configured rules)
        if (/[a-z0-9]/.test(c)) t = t.concat(G.L.en_US ? G.transcribeWord(c, 'en_US') : []);
      }
    }
    return t;
  }

  function ruPost(t) {
    // 词尾浊辅音清化 (Final voiced consonants devoice)
    var dev = { b: 'p', v: 'f', g: 'k', d: 't', Z: 'S', z: 's' };
    var last = t.length - 1;
    while (last >= 0 && !isV(t[last])) last--;
    if (last < 0) last = 0;
    for (var i = t.length - 1; i > last; i--) if (dev[t[i].p]) t[i].p = dev[t[i].p];
    // 重音：默认倒数第二音节；非重读 о → a，е → i (Stress: penultimate syllable by default; unstressed о -> a, е -> i)
    G.stressFromEnd(t, 1);
    for (var j = 0; j < t.length; j++) {
      if (!isV(t[j])) continue;
      if (t[j].s) continue;
      if (t[j].p === 'o') t[j].p = 'a';
      if (t[j].p === 'je') t[j].p = 'i';
    }
  }

  function ukPost(t) {
    var dev = { b: 'p', v: 'f', g: 'k', d: 't', Z: 'S', z: 's' };
    for (var i = t.length - 1; i >= 0 && !isV(t[i]); i--) if (dev[t[i].p]) t[i].p = dev[t[i].p];
    G.stressFromEnd(t, 1);
  }

  function bgPost(t) {
    var dev = { b: 'p', v: 'f', g: 'k', d: 't', Z: 'S', z: 's' };
    for (var i = t.length - 1; i >= 0 && !isV(t[i]); i--) if (dev[t[i].p]) t[i].p = dev[t[i].p];
    G.stressFromEnd(t, 1);
  }

  G.add({
    ru_RU: {
      code: 'ru_RU', free: 0, map: CYR_COMMON, word: cyrWord, post: ruPost,
      digits: ['ноль', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'],
      percent: 'процентов'
    },
    uk_UA: {
      code: 'uk_UA', free: 0,
      map: {
        'а': 'a', 'б': 'b', 'в': 'v', 'г': 'h', 'ґ': 'g', 'д': 'd', 'е': 'e', 'є': 'je', 'ж': 'Z',
        'з': 'z', 'и': 'ii', 'і': 'i', 'ї': 'ji', 'й': 'j', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n',
        'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'x', 'ц': 'ts',
        'ч': 'C', 'ш': 'S', 'щ': 'S', 'ь': '', 'ю': 'ju', 'я': 'ja'
      },
      word: cyrWord, post: ukPost,
      digits: ['нуль', 'один', 'два', 'три', 'чотири', 'п\'ять', 'шість', 'сім', 'вісім', 'дев\'ять'],
      percent: 'відсотків'
    },
    bg_BG: {
      code: 'bg_BG', free: 0,
      map: {
        'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ж': 'Z', 'з': 'z', 'и': 'i',
        'й': 'j', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's',
        'т': 't', 'у': 'u', 'ф': 'f', 'х': 'x', 'ц': 'ts', 'ч': 'C', 'ш': 'S', 'щ': 'St',
        'ъ': '@', 'ь': '', 'ю': 'ju', 'я': 'ja'
      },
      word: cyrWord, post: bgPost,
      digits: ['нула', 'едно', 'две', 'три', 'четири', 'пет', 'шест', 'седем', 'осем', 'девет'],
      percent: 'процента'
    }
  });

  /* ---------------- 希腊 ---------------- (---------------- Greek ----------------) */
  G.add({
    el_GR: {
      code: 'el_GR', free: 1,
      map: {
        'α': 'a', 'β': 'v', 'γ': 'G', 'δ': 'D', 'ε': 'e', 'ζ': 'z', 'η': 'i', 'θ': 'T', 'ι': 'i',
        'κ': 'k', 'λ': 'l', 'μ': 'm', 'ν': 'n', 'ξ': 'k s', 'ο': 'o', 'π': 'p', 'ρ': 'r', 'σ': 's',
        'ς': 's', 'τ': 't', 'υ': 'i', 'φ': 'f', 'χ': 'x', 'ψ': 'p s', 'ω': 'o',
        'ά': 'a', 'έ': 'e', 'ή': 'i', 'ί': 'i', 'ό': 'o', 'ύ': 'i', 'ώ': 'o', 'ϊ': 'i', 'ϋ': 'i', 'ΐ': 'i', 'ΰ': 'i',
        "'": '', '’': '', '-': ''
      },
      rules: [
        ['μπ', 'b'], ['ντ', 'd'], ['γκ', 'g'], ['γγ', 'N'], ['τσ', 'ts'], ['τζ', 'dz'],
        ['αυ', 'a v'], ['ευ', 'e v'], ['ου', 'u'],
        ['a', 'a'], ['e', 'e'], ['i', 'i'], ['o', 'o'], ['u', 'u']
      ],
      post: function (t) { G.stressFromEnd(t, 1); },
      digits: ['μηδέν', 'ένα', 'δύο', 'τρία', 'τέσσερα', 'πέντε', 'έξι', 'επτά', 'οκτώ', 'εννέα'],
      percent: 'τοις εκατό'
    }
  });

  /* ---------------- 阿拉伯 ---------------- (---------------- Arabic ----------------) */
  var AR_MAP = {
    'ا': 'a', 'ب': 'b', 'ت': 't', 'ث': 'T', 'ج': 'J', 'ح': 'H', 'خ': 'X', 'د': 'd', 'ذ': 'D',
    'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 'S', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'D', 'ع': 'q',
    'غ': 'G', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'و': 'w',
    'ي': 'j', 'ى': 'a', 'ة': 'a', 'ء': 'q', 'أ': 'a', 'إ': 'i', 'آ': 'a', 'ؤ': 'q', 'ئ': 'q',
    'ى': 'a', 'ـ': ''
  };
  G.add({
    ar_SA: {
      code: 'ar_SA', free: 1, map: AR_MAP,
      word: function (w) {
        var t = [], i, n = w.length, prevCons = false;
        for (i = 0; i < n; i++) {
          var c = w.charAt(i);
          // 短音符 (Short vowel marks)
          if ('ًٌٍَُِّْ'.indexOf(c) >= 0) {
            if (c === 'َ' || c === 'ً') t.push({ p: 'a' });
            else if (c === 'ُ' || c === 'ٌ') t.push({ p: 'u' });
            else if (c === 'ِ' || c === 'ٍ') t.push({ p: 'i' });
            else if (c === 'ّ' && t.length) t.push({ p: t[t.length - 1].p });
            prevCons = false;
            continue;
          }
          var m = AR_MAP[c];
          if (m === undefined) continue;
          if (m === 'a') { t.push({ p: 'a' }); prevCons = false; continue; }
          if (m === 'w') {
            // 与后面的 ى/ي 组成长期 (Combines with a following ى/ي into a long vowel)
            t.push({ p: 'u' });
            prevCons = false; continue;
          }
          if (m === 'j') { t.push({ p: 'i' }); prevCons = false; continue; }
          t.push({ p: m });
          prevCons = true;
        }
        // 无音符文本：给连续辅音补 a (Text without marks: insert a between consecutive consonants)
        for (var k = 1; k < t.length; k++) {
          if (!isV(t[k]) && !isV(t[k - 1]) && t[k - 1].p !== 'q') t.splice(k, 0, { p: 'a' });
        }
        G.stressFromEnd(t, 1);
        return t;
      },
      digits: ['صفر', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة'],
      percent: 'بالمئة'
    }
  });

  /* ---------------- 希伯来 ---------------- (---------------- Hebrew ----------------) */
  G.add({
    he_IL: {
      code: 'he_IL', free: 1,
      map: {
        'א': 'q', 'ב': 'b', 'ג': 'g', 'ד': 'd', 'ה': 'h', 'ו': 'v', 'ז': 'z', 'ח': 'H', 'ט': 't',
        'י': 'j', 'כ': 'k', 'ך': 'k', 'ל': 'l', 'מ': 'm', 'ם': 'm', 'נ': 'n', 'ן': 'n', 'ס': 's',
        'ע': 'q', 'פ': 'p', 'ף': 'p', 'צ': 'ts', 'ץ': 'ts', 'ק': 'k', 'ר': 'r', 'ש': 'S', 'ת': 'T',
        'ְ': '', 'ִ': 'i', 'ֵ': 'e', 'ֶ': 'e', 'ַ': 'a', 'ָ': 'a', 'ֹ': 'o', 'ֻ': 'u', 'ּ': '', 'ׁ': '', 'ׂ': ''
      },
      word: function (w) {
        var t = [], i, n = w.length;
        for (i = 0; i < n; i++) {
          var c = w.charAt(i);
          var m = this.map[c];
          if (m === undefined) continue;
          if (m === '') continue;
          if (m === 'j') { t.push({ p: 'i' }); continue; }
          if (m === 'v') { t.push({ p: 'u' }); continue; }
          if (m === 'h' && i === n - 1) continue;
          t.push({ p: m });
          // 没有元音点符时补一个 a（只在词中间） (Without vowel points an a is inserted (word-internally only))
          if (!isV(t[t.length - 1]) && i + 1 < n) {
            var nx = w.charAt(i + 1);
            if (!isV({ p: this.map[nx] })) t.push({ p: 'a' });
          }
        }
        G.stressFromEnd(t, 1);
        return t;
      },
      digits: ['אפס', 'אחד', 'שניים', 'שלושה', 'ארבעה', 'חמישה', 'שישה', 'שבעה', 'שמונה', 'תשעה'],
      percent: 'אחוז'
    }
  });

  /* ---------------- 印地语（天城文） ---------------- (---------------- Hindi (Devanagari) ----------------) */
  var DEV_C = {
    'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'g', 'ङ': 'N', 'च': 'C', 'छ': 'C', 'ज': 'J', 'झ': 'J', 'ञ': 'Y',
    'ट': 'rt', 'ठ': 'rt', 'ड': 'rd', 'ढ': 'rd', 'ण': 'rn', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'd', 'न': 'n',
    'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'b', 'म': 'm', 'य': 'j', 'र': 'r', 'ल': 'l', 'व': 'v',
    'श': 'S', 'ष': 'S', 'स': 's', 'ह': 'h', 'ळ': 'rl', 'क़': 'q', 'ख़': 'x', 'ग़': 'G', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'r', 'फ़': 'f'
  };
  var DEV_V = { 'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u', 'ए': 'e', 'ऐ': 'ae', 'ओ': 'o', 'औ': 'O', 'ऋ': 'r' };
  var DEV_MATRA = { 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'ae', 'ो': 'o', 'ौ': 'O', 'ृ': 'r' };

  G.add({
    hi_IN: {
      code: 'hi_IN', free: 1, map: {},
      word: function (w) {
        var t = [], i = 0, n = w.length;
        while (i < n) {
          var c = w.charAt(i);
          if (DEV_V[c]) { t.push({ p: DEV_V[c] }); i++; continue; }
          if (DEV_C[c]) {
            t.push({ p: DEV_C[c] });
            i++;
            // 后面是元音符号？ (Followed by a vowel sign?)
            if (i < n && DEV_MATRA[w.charAt(i)]) { t.push({ p: DEV_MATRA[w.charAt(i)] }); i++; }
            else if (i < n && w.charAt(i) === '्') { i++; }           // 半音，不发音 (Half form, not pronounced)
            else if (i < n && (w.charAt(i) === 'ं' || w.charAt(i) === 'ँ')) { t.push({ p: 'n' }); i++; }
            else if (i === n) { /*词尾默认 a 省略 (word-final a dropped by default) */ }
            else t.push({ p: 'a' });                                   // 固有 a (Inherent a)
            continue;
          }
          if (c === 'ं' || c === 'ँ') { t.push({ p: 'n' }); i++; continue; }
          if (c === 'ः') { t.push({ p: 'h' }); i++; continue; }
          if (c === '्') { i++; continue; }
          i++;
        }
        G.stressFromEnd(t, 1);
        return t;
      },
      digits: ['शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ'],
      percent: 'प्रतिशत'
    }
  });

  /* ---------------- 泰语（前置元音 + 尾辅音） ---------------- (---------------- Thai (leading vowels plus final consonants) ----------------) */
  var TH_C = {
    'ก': 'k', 'ข': 'kh', 'ค': 'kh', 'ฆ': 'kh', 'ง': 'N', 'จ': 'C', 'ฉ': 'C', 'ช': 'C', 'ซ': 's', 'ญ': 'Y',
    'ด': 'd', 'ต': 't', 'ถ': 'th', 'ท': 'th', 'ธ': 'th', 'น': 'n', 'บ': 'b', 'ป': 'p', 'ผ': 'ph', 'ฝ': 'f',
    'พ': 'ph', 'ฟ': 'f', 'ภ': 'ph', 'ม': 'm', 'ย': 'j', 'ร': 'r', 'ล': 'l', 'ว': 'w', 'ส': 's', 'ศ': 's',
    'ษ': 's', 'ห': 'h', 'ฮ': 'h'
  };
  var TH_LEAD = { 'เ': 'e', 'แ': 'ae', 'โ': 'o', 'ใ': 'ai', 'ไ': 'ai' };
  var TH_V = { 'ะ': 'a', 'า': 'a', 'ิ': 'i', 'ี': 'i', 'ึ': 'ii', 'ื': 'ii', 'ุ': 'u', 'ู': 'u', 'ฤ': 'r ii', 'ฦ': 'l ii', 'ั': 'a', '็': 'e' };

  function thWord(w) {
    var t = [], cons = [], pending = null, i = 0, n = w.length;
    function flushCons() {
      for (var k = 0; k < cons.length; k++) t.push({ p: cons[k] });
      cons = [];
    }
    function flushV() {
      flushCons();
      if (pending) { t.push({ p: pending }); pending = null; }
    }
    while (i < n) {
      var c = w.charAt(i);
      if (TH_LEAD[c]) { pending = TH_LEAD[c]; i++; continue; }
      if (TH_V[c]) {
        flushV();
        var vv = TH_V[c].split(' ');
        for (var q = 0; q < vv.length; q++) t.push({ p: vv[q] });
        i++; continue;
      }
      if (c === 'ำ') {
        flushV();
        t.push({ p: 'a' }); t.push({ p: 'm' });
        i++; continue;
      }
      if (c === 'อ') {           // 元音载体，单独出现即 /ɔ/ (Vowel carrier, /ɔ/ when it stands alone)
        flushV();
        t.push({ p: 'o' });
        i++; continue;
      }
      if (TH_C[c]) {
        t.push({ p: TH_C[c] });
        if (pending) { t.push({ p: pending }); pending = null; }
        i++; continue;
      }
      if ('่้๊๋์็'.indexOf(c) >= 0) { i++; continue; }
      i++;
    }
    flushV();
    return t;
  }

  G.add({
    th_TH: {
      code: 'th_TH', free: 1, map: {}, rules: [],
      word: thWord,
      digits: ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'],
      percent: 'เปอร์เซ็นต์'
    }
  });

  /* ---------------- 韩语（谚文，算法拼读） ---------------- (---------------- Korean (Hangul, algorithmically read) ----------------) */
  var KO_L = { 'ㄱ': 'g', 'ㄲ': 'k', 'ㄴ': 'n', 'ㄷ': 'd', 'ㄸ': 't', 'ㄹ': 'r', 'ㅁ': 'm', 'ㅂ': 'b', 'ㅃ': 'p', 'ㅅ': 's', 'ㅆ': 's', 'ㅇ': '', 'ㅈ': 'J', 'ㅉ': 'J', 'ㅊ': 'C', 'ㅋ': 'kh', 'ㅌ': 'th', 'ㅍ': 'ph', 'ㅎ': 'h' };
  var KO_V = {
    'ㅏ': 'a', 'ㅐ': 'ae', 'ㅑ': 'ja', 'ㅒ': 'jae', 'ㅓ': '@', 'ㅔ': 'e', 'ㅕ': 'j@', 'ㅖ': 'je',
    'ㅗ': 'o', 'ㅘ': 'wa', 'ㅙ': 'wae', 'ㅚ': 'oe', 'ㅛ': 'jo', 'ㅜ': 'u', 'ㅝ': 'w@', 'ㅞ': 'we',
    'ㅟ': 'wi', 'ㅠ': 'ju', 'ㅡ': 'ii', 'ㅢ': 'ii', 'ㅣ': 'i'
  };
  var KO_T = { 'ㄱ': 'k', 'ㄴ': 'n', 'ㄷ': 't', 'ㄹ': 'l', 'ㅁ': 'm', 'ㅂ': 'p', 'ㅅ': 't', 'ㅆ': 't', 'ㅇ': 'N', 'ㅈ': 't', 'ㅊ': 't', 'ㅋ': 'k', 'ㅌ': 't', 'ㅍ': 'p', 'ㅎ': 't' };

  function koHangul(ch) {
    var code = ch.charCodeAt(0);
    if (code < 0xAC00 || code > 0xD7A3) return null;
    var s = code - 0xAC00;
    var l = Math.floor(s / 588), v = Math.floor((s % 588) / 28), t = s % 28;
    var L = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'][l];
    var V = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ', 'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ'][v];
    var T = t ? ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'][t] : '';
    return { L: L, V: V, T: T };
  }

  G.add({
    ko_KR: {
      code: 'ko_KR', free: 1, map: {},
      word: function (w) {
        var t = [];
        for (var i = 0; i < w.length; i++) {
          var h = koHangul(w.charAt(i));
          if (!h) {
            if (/[a-zA-Z]/.test(w.charAt(i))) t = t.concat(G.transcribeWord(w.charAt(i), 'en_US'));
            continue;
          }
          if (KO_L[h.L]) t.push({ p: KO_L[h.L] });
          // 复合元音用连读 (Compound vowels use liaison)
          var vv = KO_V[h.V].split(' ');
          for (var k = 0; k < vv.length; k++) t.push({ p: vv[k] });
          if (h.T && KO_T[h.T]) t.push({ p: KO_T[h.T] });
        }
        t.forEach(function (x) { if (isV(x) && x.p === 'ii') x.p = 'ii'; });
        return t;
      },
      digits: ['영', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'],
      percent: '퍼센트'
    }
  });

  /* ---------------- 日语（假名 + 汉字音读） ---------------- (---------------- Japanese (kana plus kanji readings) ----------------) */
  var KANA = {
    'あ': 'a', 'い': 'i', 'う': 'u', 'え': 'e', 'お': 'o',
    'か': 'k a', 'き': 'k i', 'く': 'k u', 'け': 'k e', 'こ': 'k o',
    'が': 'g a', 'ぎ': 'g i', 'ぐ': 'g u', 'げ': 'g e', 'ご': 'g o',
    'さ': 's a', 'し': 'S i', 'す': 's u', 'せ': 's e', 'そ': 's o',
    'ざ': 'z a', 'じ': 'J i', 'ず': 'z u', 'ぜ': 'z e', 'ぞ': 'z o',
    'た': 't a', 'ち': 'C i', 'つ': 'ts u', 'て': 't e', 'と': 't o',
    'だ': 'd a', 'ぢ': 'J i', 'づ': 'z u', 'で': 'd e', 'ど': 'd o',
    'な': 'n a', 'に': 'n i', 'ぬ': 'n u', 'ね': 'n e', 'の': 'n o',
    'は': 'h a', 'ひ': 'h i', 'ふ': 'f u', 'へ': 'h e', 'ほ': 'h o',
    'ば': 'b a', 'び': 'b i', 'ぶ': 'b u', 'べ': 'b e', 'ぼ': 'b o',
    'ぱ': 'p a', 'ぴ': 'p i', 'ぷ': 'p u', 'ぺ': 'p e', 'ぽ': 'p o',
    'ま': 'm a', 'み': 'm i', 'む': 'm u', 'め': 'm e', 'も': 'm o',
    'や': 'j a', 'ゆ': 'j u', 'よ': 'j o',
    'ら': 'r a', 'り': 'r i', 'る': 'r u', 'れ': 'r e', 'ろ': 'r o',
    'わ': 'w a', 'を': 'o', 'ん': 'n', 'ゔ': 'v u',
    'きゃ': 'k j a', 'きゅ': 'k j u', 'きょ': 'k j o',
    'しゃ': 'S a', 'しゅ': 'S u', 'しょ': 'S o',
    'ちゃ': 'C a', 'ちゅ': 'C u', 'ちょ': 'C o',
    'にゃ': 'n j a', 'にゅ': 'n j u', 'にょ': 'n j o',
    'ひゃ': 'h j a', 'ひゅ': 'h j u', 'ひょ': 'h j o',
    'みゃ': 'm j a', 'みゅ': 'm j u', 'みょ': 'm j o',
    'りゃ': 'r j a', 'りゅ': 'r j u', 'りょ': 'r j o',
    'ぎゃ': 'g j a', 'ぎゅ': 'g j u', 'ぎょ': 'g j o',
    'じゃ': 'J a', 'じゅ': 'J u', 'じょ': 'J o',
    'びゃ': 'b j a', 'びゅ': 'b j u', 'びょ': 'b j o',
    'ぴゃ': 'p j a', 'ぴゅ': 'p j u', 'ぴょ': 'p j o',
    'てぃ': 't i', 'でぃ': 'd i', 'ふぁ': 'f a', 'ふぇ': 'f e', 'ふぉ': 'f o', 'うぇ': 'w e', 'うぃ': 'w i'
  };

  function kanaToPhones(s) {
    var out = [], i = 0;
    while (i < s.length) {
      var two = s.substr(i, 2), one = s.charAt(i);
      if (KANA[two]) { out = out.concat(toks(KANA[two])); i += 2; continue; }
      if (KANA[one]) { out = out.concat(toks(KANA[one])); i++; continue; }
      if (one === 'ー') { // 长音 (Long vowels)
        for (var k = out.length - 1; k >= 0; k--) if (isV(out[k])) { out.push({ p: out[k].p }); break; }
        i++; continue;
      }
      if (one === 'っ') { out.push({ p: 'GEM' }); i++; continue; }
      i++;
    }
    return out;
  }

  function katakanaToHira(s) {
    var o = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0x30A1 && c <= 0x30F6) o += String.fromCharCode(c - 0x60);
      else o += s.charAt(i);
    }
    return o;
  }

  G.add({
    ja_JP: {
      code: 'ja_JP', free: 1, map: {},
      word: function (w) {
        var t = [], i = 0;
        while (i < w.length) {
          var ch = w.charAt(i);
          var code = ch.charCodeAt(0);
          if (code >= 0x3040 && code <= 0x30FF) {
            // 假名（片假名转平假名后查表） (Kana (katakana converted to hiragana, then looked up))
            var j = i;
            while (j < w.length && w.charCodeAt(j) >= 0x3040 && w.charCodeAt(j) <= 0x30FF) j++;
            t = t.concat(kanaToPhones(katakanaToHira(w.slice(i, j).replace(/[・]/g, ''))));
            i = j;
            continue;
          }
          if (code >= 0x4E00 && code <= 0x9FFF) {
            var rd = global.MCTTS_KANJI && global.MCTTS_KANJI[ch];
            if (rd) t = t.concat(kanaToPhones(katakanaToHira(rd)));
            else t.push({ p: 'a' });   // 表里没有的字不硬编，发一个中性音 (Characters missing from the table are not hard-coded; emit a neutral sound)
            i++; continue;
          }
          if (/[A-Za-z]/.test(ch)) t = t.concat(G.transcribeWord(ch, 'en_US'));
          i++;
        }
        // 促音：把下一个辅音复制一遍（闭塞拉长） (Gemination: copy the next consonant (lengthened closure))
        var out = [];
        for (var k = 0; k < t.length; k++) {
          if (t[k].p === 'GEM') { if (k + 1 < t.length) out.push({ p: t[k + 1].p, g: 1 }); continue; }
          out.push(t[k]);
        }
        return out;
      },
      digits: ['ゼロ', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'],
      percent: 'パーセント'
    }
  });

  /* ---------------- 中文（拼音） ---------------- (---------------- Chinese (pinyin) ----------------) */
  var INIT = ['zh', 'ch', 'sh', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'r', 'z', 'c', 's', 'y', 'w'];
  var INIT_PH = {
    zh: 'tc', ch: 'tch', sh: 'S', r: 'r', j: 'tc', q: 'tch', x: 'S', z: 'ts', c: 'tsh', s: 's',
    b: 'p', p: 'ph', d: 't', t: 'th', g: 'k', k: 'kh', m: 'm', n: 'n', l: 'l', f: 'f', h: 'x'
  };
  var INIT2 = ['zh', 'ch', 'sh', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'r', 'z', 'c', 's'];
  var FIN = {
    a: 'a', o: 'o', e: 'eu', i: 'i', u: 'u', v: 'y',
    ai: 'a i', ei: 'e i', ao: 'a u', ou: 'o u',
    an: 'a n', en: '@ n', ang: 'a N', eng: '@ N', ong: 'u N', er: 'er',
    ia: 'i a', ie: 'i E', iao: 'i a u', iu: 'i o u', ian: 'i E n', in: 'i n', iang: 'i a N', ing: 'i N', iong: 'i u N',
    ua: 'u a', uo: 'u o', uai: 'u a i', ui: 'u e i', uan: 'u a n', un: 'u @ n', uang: 'u a N', ueng: 'u @ N',
    ve: 'y E', van: 'y E n', vn: 'y @ n', ue: 'y E', u: 'u'
  };

  function finPhones(fin, tone) {
    var out = [], f = FIN[fin];
    if (!f) {
      // 兜底：逐字母，绝不整段丢掉 (Fallback: letter by letter, never drop a whole segment)
      for (var i = 0; i < fin.length; i++) {
        var c = fin.charAt(i);
        if (FIN[c] && FIN[c].indexOf(' ') < 0) out.push({ p: FIN[c] });
        else if (c === 'n') out.push({ p: 'n' });
        else if (c === 'N') out.push({ p: 'N' });
      }
      if (!out.length) out.push({ p: '@' });
    } else {
      var parts = f.split(' ');
      for (var k = 0; k < parts.length; k++) out.push({ p: parts[k] });
    }
    if (tone) {
      for (var q = out.length - 1; q >= 0; q--) if (isV(out[q])) { out[q].tone = tone; break; }
    }
    return out;
  }

  function pinyinPhones(py) {
    var tone = 0, m = py.match(/([1-5])$/);
    if (m) { tone = +m[1]; if (tone === 5) tone = 0; py = py.slice(0, -1); }
    py = py.replace(/ü/g, 'v').replace(/u:/g, 'v').replace(/ê/g, 'e');
    var ini = '', i, out = [];
    if (py.charAt(0) === 'y') {
      var r1 = py.slice(1);
      if (!r1) r1 = 'i';
      if (r1.charAt(0) === 'u') {
        var t1 = r1 === 'u' ? 'v' : (r1 === 'ue' ? 've' : (r1 === 'uan' ? 'van' : (r1 === 'un' ? 'vn' : r1)));
        return finPhones(t1, tone);
      }
      out.push({ p: 'j' });
      var t2 = r1 === 'i' ? 'i' : r1;
      return out.concat(finPhones(t2, tone));
    }
    if (py.charAt(0) === 'w') {
      var r2 = py.slice(1);
      if (!r2) r2 = 'u';
      out.push({ p: 'w' });
      return out.concat(finPhones(r2 === 'u' ? 'u' : r2, tone));
    }
    for (i = 0; i < INIT2.length; i++) if (py.indexOf(INIT2[i]) === 0) { ini = INIT2[i]; break; }
    var fin = py.slice(ini.length);
    if (!fin) fin = 'i';
    if ((ini === 'j' || ini === 'q' || ini === 'x') && fin.charAt(0) === 'u') fin = 'v' + fin.slice(1);
    else if ((ini === 'j' || ini === 'q' || ini === 'x') && fin === 'ue') fin = 've';
    // 舌尖元音：zhi chi shi ri zi ci si (Apical vowels: zhi chi shi ri zi ci si)
    if (fin === 'i' && /^(zh|ch|sh|r|z|c|s)$/.test(ini)) {
      // 舌尖元音：声母必须保留（曾经这里直接 return，把「次/是/只」读成了纯元音） (Apical vowels: the initial must be kept (this used to return early, reading ci/shi/zhi as bare vowels))
      if (INIT_PH[ini]) out.push({ p: INIT_PH[ini] });
      var z0 = [{ p: 'ii' }];
      if (tone) z0[0].tone = tone;
      return out.concat(z0);
    }
    if (ini && INIT_PH[ini]) out.push({ p: INIT_PH[ini] });
    return out.concat(finPhones(fin, tone));
  }

  /* 方言朗读：粤语走粤拼字表，官话方言走「普通话拼音 → 调值/声韵规则」 (Dialect speech: Cantonese uses the Jyutping table, Mandarin dialects use pinyin -> tone values / initial-final rules)
   * 默认不启用（MCTTS_DIA.get()==='none'），此时完全走原来的普通话路径。（* Off by default (MCTTS_DIA.get()==='none'), in which case the original Mandarin path is used unchanged.） */
  function diaWord(w, DIA) {
    var id = DIA.get(), t = [], i, ch, code, py, tone, m, M, q, d, toks2;
    for (i = 0; i < w.length; i++) {
      ch = w.charAt(i);
      code = ch.charCodeAt(0);
      if (code >= 0x4E00 && code <= 0x9FFF) {
        if (id === 'yue') {
          var hit = DIA.yueMatch && DIA.yueMatch(w, i);
          if (hit) {
            for (var h = 0; h < hit.syls.length; h++) {
              var tk2 = DIA.jyutSyllable(hit.syls[h]);
              if (tk2 && tk2.length) t = t.concat(tk2); else t.push({ p: '@', tone: 0 });
            }
            i += hit.len - 1;
            continue;
          }
          var syl = DIA.yueOf(ch), tk = syl ? DIA.jyutSyllable(syl) : null;
          if (tk && tk.length) { t = t.concat(tk); continue; }
          py = global.MCTTS_PINYIN && global.MCTTS_PINYIN[ch];   // 粤拼表没收录的字，退回普通话音 (Characters missing from the Jyutping table fall back to the Mandarin reading)
          if (py) t = t.concat(pinyinPhones(py));
          else t.push({ p: '@', tone: 0 });
          continue;
        }
        M = DIA.mand[id] || null;
        py = global.MCTTS_PINYIN && global.MCTTS_PINYIN[ch];
        if (!py) { t.push({ p: '@', tone: 0 }); continue; }
        m = /([1-5])$/.exec(py);
        tone = m ? +m[1] : 0;
        if (tone === 5) tone = 0;
        var basePy = py.replace(/[1-5]$/, '');
        if (M && M.pinyin) basePy = M.pinyin(basePy);
        toks2 = pinyinPhones(basePy + (tone ? tone : ''));
        if (tone && M && M.tone && M.tone[tone]) {
          for (q = toks2.length - 1; q >= 0; q--) {
            d = PH[toks2[q].p];
            if (d && d.t === 'v') { toks2[q].pt = M.tone[tone]; toks2[q].tone = tone; break; }
          }
        }
        t = t.concat(toks2);
        continue;
      }
      if (/[A-Za-z]/.test(ch)) t = t.concat(G.transcribeWord(ch, 'en_US'));
    }
    return t;
  }

  function zhWord(w) {
    var DIA = global.MCTTS_DIA;
    if (DIA && DIA.isActive && DIA.isActive()) return diaWord(w, DIA);
    var t = [];
    for (var i = 0; i < w.length; i++) {
      var ch = w.charAt(i);
      var code = ch.charCodeAt(0);
      if (code >= 0x4E00 && code <= 0x9FFF) {
        var py = global.MCTTS_PINYIN && global.MCTTS_PINYIN[ch];
        if (py) t = t.concat(pinyinPhones(py));
        else t.push({ p: '@', tone: 0 });
        continue;
      }
      if (/[A-Za-z]/.test(ch)) t = t.concat(G.transcribeWord(ch, 'en_US'));
    }
    return t;
  }

  G.add({
    zh_CN: { code: 'zh_CN', free: 1, map: {}, word: zhWord,
      digits: ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'], percent: '百分之' },
    zh_TW: { code: 'zh_TW', free: 1, map: {}, word: zhWord,
      digits: ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'], percent: '百分之' }
  });
})(typeof window !== 'undefined' ? window : globalThis);
