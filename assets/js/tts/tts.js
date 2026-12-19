/* MC工具箱 · 语音合成门面：音色档案、韵律、播放、缓存 (MC Toolbox · speech synthesis facade: voice profiles, prosody, playback, caching)
 * 对外只有几个方法：ensureVoice / speak / synthesize / wavBlob / stop（* The public surface is a few methods: ensureVoice / speak / synthesize / wavBlob / stop）
 */
(function (global) {
  'use strict';
  var CORE = global.MCTTS_CORE, G = global.MCTTS_G2P;
  var VKEY = 'mctTtsVoiceV1';

  var LANGS = ['zh_CN', 'zh_TW', 'en_US', 'en_GB', 'ja_JP', 'ko_KR', 'fr_FR', 'de_DE', 'es_ES', 'es_MX',
    'pt_BR', 'pt_PT', 'ru_RU', 'it_IT', 'pl_PL', 'tr_TR', 'nl_NL', 'sv_SE', 'da_DK', 'nb_NO', 'fi_FI',
    'cs_CZ', 'hu_HU', 'ro_RO', 'bg_BG', 'el_GR', 'uk_UA', 'id_ID', 'vi_VN', 'th_TH', 'ar_SA', 'he_IL', 'hi_IN'];

  var T = {
    voice: null, ctx: null, src: null, cache: {}, playing: false, startedAt: 0, dur: 0,
    onState: null, timer: 0, utter: null
  };

  /* ---------- 发音引擎 ---------- (---------- speech engine ----------)
   * auto   优先用手机/系统自带的语音包（清楚、像真人），没有才退回自研合成（* auto   prefer the phone's / system voice packs (clear, human-like), fall back to our own synthesis only when absent）
   * system 只用系统语音包（* system use the system voice pack only）
   * synth  只用自研合成（纯 JS 算波形的那个）（* synth  use our own synthesis only (the pure-JS waveform engine)）
   * 自研合成是离线、零素材兜底，但共振峰合成的清晰度天生比不过专业语音包，（* Our own synthesis is the offline, zero-asset fallback, but formant synthesis is inherently less clear than professional voice packs,）
   * 所以在能用到系统语音的地方就别硬用自研的。（* so never force it where a system voice is available.）
   */
  var EKEY = 'mctTtsEngine', ENGINE = 'auto';
  try {
    var e0 = localStorage.getItem(EKEY);
    if (e0 === 'auto' || e0 === 'system' || e0 === 'synth') ENGINE = e0;
  } catch (e) { }
  T.engine = function () { return ENGINE; };
  T.setEngine = function (x) {
    if (['auto', 'system', 'synth'].indexOf(x) < 0) return ENGINE;
    ENGINE = x; T.cache = {};
    try { localStorage.setItem(EKEY, x); } catch (e) { }
    return x;
  };

  var SS = (global.speechSynthesis && global.SpeechSynthesisUtterance) ? global.speechSynthesis : null;
  var VOX = [];
  function refreshVox() { try { VOX = SS.getVoices() || []; } catch (e) { VOX = []; } }
  if (SS) {
    refreshVox();
    try { SS.addEventListener('voiceschanged', refreshVox); }
    catch (e) { try { SS.onvoiceschanged = refreshVox; } catch (e2) { } }
  }
  function sysCode(code) { return String(code || 'zh_CN').replace('_', '-'); }
  function pickVox(code) {
    if (!SS) return null;
    refreshVox();
    var want = sysCode(code).toLowerCase(), base = want.split('-')[0];
    var exact = null, loose = null;
    for (var i = 0; i < VOX.length; i++) {
      var l = String(VOX[i].lang || '').replace('_', '-').toLowerCase();
      if (l === want) { if (!exact) exact = VOX[i]; }
      else if (l.split('-')[0] === base && !loose) loose = VOX[i];
    }
    return exact || loose || null;
  }
  /* 这台设备能不能用系统语音读这门语言 (Whether this device can read this language with a system voice) */
  T.systemReady = function (code) { return !!(SS && pickVox(code)); };
  T.systemVoiceName = function (code) {
    var v = pickVox(code);
    return v ? (v.name || v.lang || '') : '';
  };

  /* ---------- 音色档案：第一次生成后长期保存 ---------- (---------- voice profile: generated once and kept ----------) */
  function storeGet() {
    try { var s = localStorage.getItem(VKEY); return s ? JSON.parse(s) : null; } catch (e) { return null; }
  }
  function storeSet(v) {
    try { localStorage.setItem(VKEY, JSON.stringify({ seed: v.seed, id: v.id, born: v.born || new Date().toISOString() })); } catch (e) { }
  }

  T.ensureVoice = function () {
    if (T.voice) return T.voice;
    var st = storeGet();
    if (st && typeof st.seed === 'number' && st.seed >= 0) {
      T.voice = CORE.deriveVoice(st.seed);
      T.voice.born = st.born || '';
      return T.voice;
    }
    // 首次：用「安装标识 + 固定盐」派生，同一台设备重装前不会变 (First time: derived from "install id + fixed salt", so it stays put until a reinstall on the same device)
    var salt = 'kan-mctoolbox-voice-2026';
    var dev = '';
    try {
      dev = [navigator.platform, navigator.language, screen.width, screen.height, (new Date()).getTimezoneOffset()].join('|');
    } catch (e) { dev = 'generic'; }
    var seed = CORE.hashStr(salt + '|' + dev + '|' + Math.floor(Date.now() / 86400000));
    var v = CORE.deriveVoice(seed);
    v.born = new Date().toISOString();
    storeSet(v);
    T.voice = v;
    return v;
  };

  /* 声音编号 → 种子（可跨设备、跨版本复现同一副嗓子） (Voice number -> seed (reproduces the same voice across devices and versions)) */
  T.fromId = function (id) {
    var m = String(id || '').toUpperCase().match(/MK-([A-Z0-9]{4})-([A-Z0-9]{4})/);
    if (!m) return null;
    var B = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    function dec(s) { var n = 0; for (var i = s.length - 1; i >= 0; i--) { var k = B.indexOf(s.charAt(i)); if (k < 0) return -1; n = n * 32 + k; } return n; }
    var a = dec(m[1]), b = dec(m[2]);
    if (a < 0 || b < 0) return null;
    return (b * 1048576 + a) >>> 0;
  };

  T.voiceInfo = function () {
    var v = T.ensureVoice();
    return { id: v.id, seed: v.seed, f0: v.f0, vt: +v.vt.toFixed(3), rate: +v.rate.toFixed(3) };
  };

  T.setVoice = function (idOrSeed) {
    var seed = typeof idOrSeed === 'number' ? (idOrSeed >>> 0) : T.fromId(idOrSeed);
    if (seed == null) return null;
    var v = CORE.deriveVoice(seed);
    v.born = new Date().toISOString();
    storeSet(v);
    T.voice = v;
    T.cache = {};
    return v;
  };

  /* ---------- 韵律 ---------- (---------- prosody ----------) */
  var RATE = { ja_JP: 0.80, zh_CN: 1.00, zh_TW: 1.00, ko_KR: 0.96, vi_VN: 0.94, th_TH: 1.00, ar_SA: 1.00, he_IL: 1.02, hi_IN: 1.00 };
  /* 语速：数值越大越慢（音素时长按倍数放大）。默认 1.28，比原速慢两成多。 (Speed: larger is slower (phoneme durations scaled). Default 1.28, a fifth slower than natural.)
     界面上的「语速」下拉会调这里，并写进 localStorage，下次启动沿用。（The UI speed dropdown drives this and writes it to localStorage for the next start.） */
  var SPEED = 1.28;
  try { var sp0 = parseFloat(localStorage.getItem('mct_tts_speed')); if (sp0 >= 0.7 && sp0 <= 2.2) SPEED = sp0; } catch (e) { }
  T.speed = function () { return SPEED; };
  T.setSpeed = function (x) {
    x = +x;
    if (!(x >= 0.7 && x <= 2.2)) return SPEED;
    SPEED = x; T.cache = {};
    try { localStorage.setItem('mct_tts_speed', String(x)); } catch (e) { }
    return SPEED;
  };
  var BASE_V = 108, BASE_C = { stop: 62, fric: 58, aff: 72, nas: 64, liq: 68, glide: 72 };

  function plan(tokens, code, v) {
    var rate = (RATE[code] || 1.0) * v.rate * SPEED;
    var out = [], i = 0;
    while (i < tokens.length) {
      // 收集一个短语 (Collect one phrase)
      var phrase = [], pauses = [];
      while (i < tokens.length) {
        var t = tokens[i];
        if (t.p === 'PAUSE') { pauses.push(Math.round((t.ms || 180) * (0.6 + 0.4 * SPEED))); i++; break; }
        if (t.p === 'GAP') { phrase.push({ p: 'GAP', ms: Math.round(55 * SPEED) }); i++; continue; }
        phrase.push(t); i++;
      }
      if (!phrase.length) { if (pauses.length) out.push({ pause: pauses[0] }); continue; }
      var nSyl = 0;
      for (var k = 0; k < phrase.length; k++) if (G.isVowel(phrase[k])) nSyl++;
      var q = pauses.length && /^[?？]/.test('') ? 0 : 0;
      var DIA = global.MCTTS_DIA;
      var diaOn = !!(DIA && DIA.isActive && DIA.isActive() && /^zh/.test(code));
      // 方言模式压平句调：音高空间要留给字调，否则句尾下倾会吃掉粤语 21/13 的对比 (Dialect mode flattens sentence intonation: pitch space must stay for lexical tones, otherwise the falling tail swallows the Cantonese 21/13 contrast)
      var f0s = v.f0 * (diaOn ? 1.04 : 1.10), f0e = v.f0 * (diaOn ? 0.95 : 0.86);
      for (var k2 = 0; k2 < phrase.length; k2++) {
        var tk = phrase[k2];
        if (tk.p === 'GAP') { out.push({ pause: 55 }); continue; }
        var ph = CORE.PH[tk.p];
        if (!ph) continue;
        var prog = nSyl ? (k2 / phrase.length) : 0;
        var base = f0s + (f0e - f0s) * prog;
        if (tk.s) base *= 1.14;
        var ms;
        var type = ph.t;
        if (type === 'v') {
          ms = BASE_V * (tk.s ? 1.45 : 1) * rate;
          if (tk.tone === 0 || tk.tone === undefined) ms *= 1.0;
          if (code === 'ja_JP') ms *= 2.0; // 日语：一个假名一个短元音，塞音短 (Japanese: one mora per short vowel, short stops)
        } else if (type === 'glide') ms = 62 * rate;
        else if (type === 'liq') ms = BASE_C.liq * rate;
        else if (type === 'nas') ms = BASE_C.nas * rate;
        else if (type === 'stop') ms = BASE_C.stop * rate * (ph.asp ? 1.25 : 1);
        else if (type === 'fric') ms = BASE_C.fric * rate;
        else if (type === 'aff') ms = BASE_C.aff * rate;

        if (tk.dur) ms *= tk.dur;   // 入声：整字缩短 (Entering tones: the whole syllable shortened)

        var f0a = base, f0b = base;
        if (type === 'v' && tk.pt && tk.pt.length >= 2) {
          // 方言调值直接给基频端点（2 点＝平/升/降，3 点＝降升，如 213） (Dialect tone values drive F0 endpoints directly (2 points = level/rise/fall, 3 points = fall-rise, e.g. 213))
          if (tk.pt.length >= 3) {
            var h1 = ms * 0.48, h2 = ms - h1;
            out.push({ p: tk.p, ms: Math.max(18, h1), f0a: base * tk.pt[0], f0b: base * tk.pt[1], gain: tk.s ? 1.08 : 1 });
            out.push({ p: tk.p, ms: Math.max(18, h2), f0a: base * tk.pt[1], f0b: base * tk.pt[2], gain: tk.s ? 1.08 : 1 });
            continue;
          }
          f0a = base * tk.pt[0]; f0b = base * tk.pt[1];
        } else if (type === 'v' && tk.tone) {
          var tone = tk.tone;
          if (tone === 1) { f0a = base * 1.04; f0b = base * 1.04; }
          else if (tone === 2) { f0a = base * 0.90; f0b = base * 1.20; }
          else if (tone === 3) { f0a = base * 1.00; f0b = base * 0.84; }
          else if (tone === 4) { f0a = base * 1.24; f0b = base * 0.78; }
          else if (tone === 5) { f0a = base * 1.06; f0b = base * 0.72; }
        }
        // 句末降调 + 拉长 (Falling, lengthened sentence end)
        if (k2 === phrase.length - 1 && type === 'v') { ms *= 1.28; f0b *= 0.92; }
        /* 重音：一句话第一个音节最重、末音节收轻，中间平。 (Stress: the first syllable of a sentence is heaviest, the last lightest, the middle flat.)
           以前所有音节等响度，耳朵抓不到词边界，听感是一串珠子。（Every syllable used to have equal loudness, so the ear found no word boundaries and it sounded like beads on a string.） */
        var acc = 1;
        if (type === 'v') {
          var rel = phrase.length > 1 ? k2 / (phrase.length - 1) : 0;
          acc = 1.30 - 0.52 * rel;             // 1.30 → 0.78
          if (k2 === 0) acc += 0.05;
        }
        out.push({ p: tk.p, ms: Math.max(18, ms), f0a: f0a, f0b: f0b, gain: (tk.s ? 1.08 : 1) * acc });
      }
      if (pauses.length) out.push({ pause: Math.max(60, pauses[0]) });
    }
    return out;
  }

  /* ---------- 合成 ---------- (---------- synthesis ----------) */
  function render(text, code) {
    var v = T.ensureVoice();
    var t0 = (global.performance && performance.now) ? performance.now() : Date.now();
    var synth = new CORE.Synth(v, { breathy: /^(zh|ja|ko|vi|th|hi)/.test(code) });
    var voiced = 0, nPhon = 0;
    /* 长文本按句切分逐句合成，句间插静音： (Long text is split into sentences and synthesised one at a time with silence in between:)
       以前整段连读，句子之间没有停顿，听感是一口气不断的怪声。（The old build read everything in one run with no pauses between sentences, sounding like one unbroken strange noise.） */
    var parts = [], cur = '', txtAll = String(text || '');
    for (var ci = 0; ci < txtAll.length; ci++) {
      var ch = txtAll.charAt(ci);
      cur += ch;
      if ('。！？!?；;\n'.indexOf(ch) >= 0) { parts.push(cur); cur = ''; }
    }
    if (cur) parts.push(cur);
    if (!parts.length) parts = [txtAll];
    for (var pi = 0; pi < parts.length; pi++) {
      var segs = plan(G.transcribe(parts[pi], code), code, v);
      nPhon += segs.length;
      for (var i = 0; i < segs.length; i++) {
        var s = segs[i];
        if (s.pause) { synth.silence(s.pause); continue; }
        var ph = CORE.PH[s.p];
        if (!ph) continue;
        if (ph.t === 'v' && s.f0a && s.f0b && s.f0b !== s.f0a && s.ms > 90) {
          // 声调/升降调分两段渲染，保留相位连续 (Tone and pitch contour are rendered in two segments to keep phase continuity)
          synth.render(ph, s.ms / 2, { f0a: s.f0a, f0b: s.f0a, gain: s.gain, nextF1: ph.f[0] });
          synth.render(ph, s.ms / 2, { f0a: s.f0a, f0b: s.f0b, gain: s.gain, nextF1: ph.f[0] });
        } else {
          synth.render(ph, s.ms, { f0a: s.f0a, f0b: s.f0b, gain: s.gain, nextF1: (ph.f && ph.f[0]) || 700 });
        }
        if (ph.t === 'v') {
          voiced++;
          /* 字与字之间留一点缝：连成一片是「听不出字」的另一半原因 (Leave a small gap between characters: running them together is the other half of "cannot make out the words") */
          if (i < segs.length - 1) synth.silence(10);
        }
      }
      if (pi < parts.length - 1) synth.silence(190);
    }
    var samples = CORE.finish(synth.samples);
    var t1 = (global.performance && performance.now) ? performance.now() : Date.now();
    return {
      samples: samples, sr: CORE.SR, seconds: samples.length / CORE.SR,
      chars: text.length, phonemes: nPhon, syllables: voiced,
      ms: Math.round(t1 - t0), code: code
    };
  }

  function diaId() {
    var DIA = global.MCTTS_DIA;
    return (DIA && DIA.get && DIA.get()) || 'none';
  }

  function cacheKey(text, code) {
    // 方言进缓存键：切换方言后必须重新合成，否则会放出上一段的音频 (The dialect goes into the cache key: switching dialects must resynthesise, otherwise the previous audio is played)
    return (T.voice ? T.voice.id : '?') + '|' + code + '|' + diaId() + '|' + text.length + '|' + CORE.hashStr(text);
  }

  T.synthesize = function (text, code) {
    code = code || 'zh_CN';
    if (!G.L[code]) code = 'en_US';
    text = String(text || '').trim();
    if (!text) return null;
    var k = cacheKey(text, code);
    if (T.cache[k]) return T.cache[k];
    var r = render(text, code);
    // 只留最近 6 条，别把内存撑爆 (Keep only the last 6 entries so memory does not blow up)
    var keys = Object.keys(T.cache);
    if (keys.length > 6) delete T.cache[keys[0]];
    T.cache[k] = r;
    return r;
  };

  T.wavBlob = function (text, code) {
    var r = T.synthesize(text, code);
    if (!r) return null;
    return new Blob([CORE.encodeWav(r.samples, r.sr)], { type: 'audio/wav' });
  };

  /* ---------- 播放 ---------- (---------- playback ----------) */
  function notify(state, extra) { if (typeof T.onState === 'function') try { T.onState(state, extra || {}); } catch (e) { } }

  T.stop = function () {
    Q.token++;                   // 作废正在跑的逐句队列，避免停完自己接着念下一句 (Invalidate the running sentence queue so a stop does not immediately continue with the next sentence)
    if (T.timer) { clearInterval(T.timer); T.timer = 0; }
    if (SS) { try { SS.cancel(); } catch (e) { } }
    T.utter = null;
    if (T.src) { try { T.src.onended = null; T.src.stop(0); } catch (e) { } T.src = null; }
    if (T.audio) { try { T.audio.pause(); } catch (e) { } T.audio = null; }
    if (T.playing) { T.playing = false; notify('stop', { at: 0, dur: T.dur }); }
  };

  /* ---------------- 分段播放 ---------------- (---------------- segmented playback ----------------)
   * 更新日志这种长文本如果一次性合成，会得到十几分钟音频、几十 MB 的 WAV：（* Long text such as the update log, synthesised in one go, becomes ten-odd minutes of audio and tens of MB of WAV:）
   * 手机上光算就要卡几十秒，播放时还一顿一顿 —— 听感就是「含糊 + 全是噪声」。（* on a phone that is tens of seconds of computation and stuttering playback -- which sounds like "mumbling plus noise".）
   * 改成一句一句合成、一句一句播：第一句一秒内出声，内存只占一句。（* Synthesising and playing sentence by sentence instead: the first sentence sounds within a second and memory holds one sentence at a time.）
   */
  function splitText(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return [];
    var parts = [], cur = '';
    for (var i = 0; i < t.length; i++) {
      var c = t.charAt(i); cur += c;
      if ('。！？；!?;\n'.indexOf(c) >= 0) { parts.push(cur); cur = ''; }
    }
    if (cur.trim()) parts.push(cur);
    /* 单句太长再按逗号切，避免一句合成好几秒还没出声 (Over-long sentences are split again at commas so a single sentence does not take seconds to start) */
    var out = [];
    for (var k = 0; k < parts.length; k++) {
      var s = parts[k];
      while (s.length > 64) {
        var cut = -1;
        for (var j = 58; j >= 20; j--) { if ('，,、'.indexOf(s.charAt(j)) >= 0) { cut = j; break; } }
        if (cut < 0) cut = 60;
        out.push(s.slice(0, cut + 1)); s = s.slice(cut + 1);
      }
      if (s.trim()) out.push(s);
    }
    return out;
  }
  T.split = splitText;

  var Q = { list: [], i: 0, code: 'zh_CN', token: 0 };

  function resampleTo(samples, from, to) {
    if (!to || Math.abs(to - from) < 1) return samples;
    var n = Math.floor(samples.length * to / from);
    var out = new Float32Array(n);
    var step = from / to;
    for (var i = 0; i < n; i++) {
      var pos = i * step, i0 = pos | 0, frac = pos - i0;
      var a = samples[i0] || 0, b = samples[i0 + 1] !== undefined ? samples[i0 + 1] : a;
      out[i] = a + (b - a) * frac;
    }
    return out;
  }

  /* 播一段 PCM，播完（或被停掉）回调 done (Play a PCM segment and call done when it finishes (or is stopped)) */
  function playPcm(r, idx, total, done) {
    function report(engine) {
      notify('play', { at: 0, dur: r.seconds, gen: r.ms, seg: idx + 1, segs: total, engine: engine || 'synth' });
    }
    function timerFor(getAt) {
      if (T.timer) clearInterval(T.timer);
      T.timer = setInterval(function () {
        if (!T.playing) { clearInterval(T.timer); T.timer = 0; return; }
        notify('progress', { at: getAt(), dur: r.seconds, seg: idx + 1, segs: total });
      }, 200);
    }
    /* ① 首选 <audio> + WAV：系统解码器按 WAV 头里的 22.05 kHz 播，任何 WebView 都不会变速变调 ((1) Prefer <audio> with WAV: the system decoder plays it at the 22.05 kHz in the WAV header, so no WebView changes speed or pitch) */
    var usedAudio = false;
    try {
      var url = URL.createObjectURL(new Blob([CORE.encodeWav(r.samples, r.sr)], { type: 'audio/wav' }));
      var a = new Audio();
      a.preload = 'auto';
      a.src = url;
      a.onended = function () { T.playing = false; try { URL.revokeObjectURL(url); } catch (e) { } done(); };
      T.audio = a;
      var pr = a.play();
      if (pr && pr.then) pr.then(function () { }).catch(function () { try { a.pause(); } catch (e) { } viaCtx(); });
      T.playing = true;
      usedAudio = true;
      report('synth');
      timerFor(function () { return a.currentTime || 0; });
      return;
    } catch (e) { }

    /* ② 退回 WebAudio ((2) Fall back to WebAudio) */
    function viaCtx() {
      try {
        var AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) throw new Error('no-audio-context');
        if (!T.ctx) T.ctx = new AC();
        if (T.ctx.state === 'suspended' && T.ctx.resume) T.ctx.resume();
        var sr = T.ctx.sampleRate || r.sr;
        var pcm = resampleTo(r.samples, r.sr, sr);
        var buf = T.ctx.createBuffer(1, pcm.length, sr);
        buf.getChannelData(0).set(pcm);
        var src = T.ctx.createBufferSource();
        src.buffer = buf; src.connect(T.ctx.destination);
        src.onended = function () { T.playing = false; done(); };
        T.src = src;
        var st = T.ctx.currentTime;
        src.start(0);
        T.playing = true;
        report('synth');
        timerFor(function () { return Math.min(T.ctx.currentTime - st, r.seconds); });
      } catch (e2) {
        notify('error', { message: '这台设备不支持播放合成音频' });
        done();
      }
    }
    if (!usedAudio) viaCtx();
  }

  /* 系统语音播一句 (Play one sentence with the system voice) */
  function speakSystem(text, code, vox, idx, total, my, then, onFail) {
    var u = new global.SpeechSynthesisUtterance(String(text));
    if (vox) u.voice = vox;
    u.lang = (vox && vox.lang) || sysCode(code);
    /* 界面上的 SPEED 越大越慢，系统 rate 越大越快，所以取倒数 (A larger SPEED in the UI means slower, while a larger system rate means faster, so invert it) */
    u.rate = Math.max(0.55, Math.min(1.6, 1.05 / SPEED));
    u.pitch = 1; u.volume = 1;
    var est = Math.max(0.6, String(text).length / (4.2 * u.rate));
    T.dur = est; T.utter = u;
    var at = 0;
    u.onend = function () {
      T.utter = null; T.playing = false;
      if (T.timer) { clearInterval(T.timer); T.timer = 0; }
      if (my !== Q.token) return;
      then();
    };
    u.onerror = function (ev) {
      T.utter = null; T.playing = false;
      if (T.timer) { clearInterval(T.timer); T.timer = 0; }
      var er = (ev && ev.error) || '';
      if (er === 'interrupted' || er === 'canceled') return;
      /* 系统语音这条路走不通（没装语音包 / 引擎不响应）→ 交给调用方回退 (The system voice path failed (no voice pack / engine not responding) -> let the caller fall back) */
      if (onFail) { onFail(er); return; }
      notify('error', { message: '系统语音播不出来：' + (er || 'unknown') });
    };
    try { SS.speak(u); } catch (e) {
      notify('error', { message: '系统语音不可用' });
      return;
    }
    T.playing = true;
    notify('play', { at: 0, dur: est, gen: 0, engine: 'system', vox: (vox && (vox.name || vox.lang)) || '系统默认', seg: idx + 1, segs: total });
    if (T.timer) clearInterval(T.timer);
    T.timer = setInterval(function () {
      if (!T.playing) { clearInterval(T.timer); T.timer = 0; return; }
      at += 0.2;
      notify('progress', { at: Math.min(at, est), dur: est, seg: idx + 1, segs: total });
    }, 200);
  }

  /* 自研合成播一句 (Play one sentence with our own synthesis) */
  function synthOnce(text, code, idx, total, my, then) {
    var r;
    try { r = T.synthesize(text, code); } catch (e) {
      notify('error', { message: String(e && e.message || e) });
      return;
    }
    if (!r || !r.samples.length) { then(); return; }
    T.dur = r.seconds;
    playPcm(r, idx, total, function () {
      if (my !== Q.token) return;        // 中途被停掉了 (Stopped midway)
      then();
    });
  }

  /* 播一句：系统语音优先，真的不行才用自研合成 (Play one sentence: system voice first, our own synthesis only when that really fails) */
  function playOne(text, code, idx, total, my, then) {
    if (ENGINE !== 'synth') {
      var vox = pickVox(code);
      if (vox) { speakSystem(text, code, vox, idx, total, my, then); return; }
      /* 有些 WebView 明明能播，getVoices() 却是空的（安卓上很常见）。 (Some WebViews can play but return an empty getVoices() (very common on Android).)
         这种情况别急着判死刑：先不带 voice 让系统自己挑，真报错再退回自研。（Do not give up yet in that case: let the system pick a voice first and fall back to our own synthesis only on a real error.） */
      if (SS && ENGINE === 'auto') {
        speakSystem(text, code, null, idx, total, my, then, function () {
          if (my !== Q.token) return;
          synthOnce(text, code, idx, total, my, then);
        });
        return;
      }
      if (ENGINE === 'system') {
        notify('error', { message: '这台设备没能用上系统语音，可在「发音引擎」里切到自研合成' });
        return;
      }
    }
    synthOnce(text, code, idx, total, my, then);
  }

  /* 对外：把任意长的文字拆句逐句播出 (Public: split any length of text and play it sentence by sentence) */
  T.speakSegments = function (segs, code) {
    if (typeof segs === 'string') segs = splitText(segs);
    code = code || 'zh_CN';
    if (!G.L[code]) code = 'en_US';
    segs = (segs || []).filter(function (x) { return String(x || '').trim(); });
    if (!segs.length) { notify('error', { message: '没有可读的文字' }); return null; }
    Q.list = segs; Q.i = 0; Q.code = code; Q.token++;
    var my = Q.token, total = segs.length;
    function next() {
      if (my !== Q.token) return;
      if (Q.i >= Q.list.length) {
        T.playing = false;
        notify('end', { at: 1, dur: 1, seg: total, segs: total });
        return;
      }
      var txt = Q.list[Q.i], idx = Q.i;
      Q.i++;
      if (idx > 0) {
        /* 句间留一点缝，像真人换气 (Leave a small gap between sentences, like a person breathing) */
        setTimeout(function () { if (my === Q.token) playOne(txt, Q.code, idx, total, my, next); }, 140);
      } else {
        playOne(txt, Q.code, idx, total, my, next);
      }
    }
    next();
    return { segments: total };
  };

  /* 兼容旧接口：T.speak(整段文字) → 内部自动拆句 (Legacy interface: T.speak(whole text) -> split internally) */
  T.speak = function (text, code, onState) {
    T.stop();
    if (onState) T.onState = onState;
    return T.speakSegments(text, code);
  };

  T.languages = LANGS;
  T.ready = function () { return !!(global.MCTTS_CORE && global.MCTTS_G2P); };
  global.MCTTS = T;
})(typeof window !== 'undefined' ? window : globalThis);
