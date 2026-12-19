/* MC工具箱 · 离线语音合成内核（声腔合成） (MC Toolbox · offline speech synthesis kernel (vocal-tract synthesis))
 * 纯 JS、零依赖、零音频素材：声音由代码现场算出来，不下载、不联网。（* Pure JS, zero dependencies, zero audio assets: the sound is computed in code, nothing is downloaded and nothing goes online.）
 * 采样 22.05 kHz 单声道，16 bit PCM。（* 22.05 kHz mono, 16-bit PCM samples.）
 *
 * 结构：（* Structure:）
 *   音色档案 voice  —— 由固定种子推出的一整套嗓音参数（基频、声道长度、气声、抖动…）（* voice profile   -- a whole set of vocal parameters derived from a fixed seed (F0, tract length, breathiness, jitter ...)）
 *   音素表 PH       —— 共振峰目标 + 发声方式（元音 / 塞音 / 擦音 / 鼻音 / 流音 / 滑音）（* PH phoneme table -- formant targets plus phonation type (vowel / stop / fricative / nasal / liquid / glide)）
 *   合成器 synth    —— 声门脉冲源 + 噪声源 → 四级共振峰级联 → 辐射补偿（* synth            -- glottal pulse source plus noise source -> four-stage formant cascade -> radiation compensation）
 *   编码 wav        —— Float32 → 16 bit PCM WAV（* wav encoding     -- Float32 -> 16-bit PCM WAV）
 *
 * 没有用任何第三方语音库；音素数据与规则都写在 tts-*.js 里，可逐行核对。（* No third-party speech library is used; phoneme data and rules live in tts-*.js and can be checked line by line.）
 */
(function (global) {
  'use strict';

  var SR = 22050;
  var PI = Math.PI;

  /* ---------------- 随机数：同一个种子永远得到同一副嗓子 ---------------- (---------------- RNG: the same seed always yields the same voice ----------------) */
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function hashStr(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  var B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function codeOf(n, len) {
    var s = '';
    for (var i = 0; i < len; i++) { s += B32.charAt(n % 32); n = Math.floor(n / 32); }
    return s;
  }

  /* 音色档案：种子 → 参数。参数只跟种子有关，所以换版本、换设备只要种子不变，声音就不变。 (Voice profile: seed -> parameters. The parameters depend only on the seed, so the voice survives version and device changes.) */
  function deriveVoice(seed) {
    var r = mulberry32(seed >>> 0);
    var vt = 0.94 + r() * 0.14;                 // 声道长度：0.94 短亮 … 1.08 低沉 (Tract length: 0.94 short and bright ... 1.08 deep)
    var f0 = (108 + r() * 42) / vt;              // 基频，声道越长越低 (Fundamental frequency; the longer the tract the lower it gets)
    var breath = 0.05 + r() * 0.10;              // 气声 (Breathiness)
    var tilt = 0.55 + r() * 0.22;                // 声门脉冲频谱倾斜 (Glottal pulse spectral tilt)
    var jitter = 0.005 + r() * 0.007;            // 周期抖动（原来 0.010+0.014，慢速下会听成噪声） (Period jitter (was 0.010+0.014, audible as noise at slow speeds))
    var shimmer = 0.025 + r() * 0.045;           // 幅度抖动 (Amplitude jitter)
    var rate = 0.90 + r() * 0.16;                // 语速 (Speech rate)
    var formantGain = 1.0 + r() * 0.12;
    var id = 'MK-' + codeOf(seed % 1048576, 4) + '-' + codeOf(Math.floor(seed / 1048576) % 1048576, 4);
    return {
      seed: seed >>> 0, id: id, f0: Math.round(f0), vt: vt, breath: breath, tilt: tilt,
      jitter: jitter, shimmer: shimmer, rate: rate, formantGain: formantGain
    };
  }

  /* ---------------- 音素表 ---------------- (---------------- phoneme table ----------------)
   * v 元音：f = F1..F3，bw = 带宽（* v vowels: f = F1..F3, bw = bandwidth）
   * stop 塞音：place 部位，voiced 是否浊，asp 送气（* stop: place of articulation, voiced, asp for aspiration）
   * fric 擦音：place，voiced（* fric fricatives: place, voiced）
   * nas 鼻音：place（* nas nasals: place）
   * liq 流音 / glide 滑音：f = F1..F3（* liq liquids / glide glides: f = F1..F3）
   */
  var P = {
    /* 元音 (Vowels) */
    a:  { t: 'v', f: [730, 1090, 2440], bw: [70, 95, 130], d: 1.00 },
    A:  { t: 'v', f: [760, 1000, 2380], bw: [80, 95, 130], d: 1.00 },
    ae: { t: 'v', f: [690, 1660, 2490], bw: [75, 95, 130], d: 1.05 },
    E:  { t: 'v', f: [560, 1840, 2500], bw: [70, 90, 130], d: 0.98 },
    e:  { t: 'v', f: [430, 2020, 2570], bw: [65, 90, 130], d: 0.96 },
    i:  { t: 'v', f: [280, 2280, 3000], bw: [55, 80, 120], d: 0.94 },
    I:  { t: 'v', f: [400, 1960, 2560], bw: [65, 90, 130], d: 0.92 },
    o:  { t: 'v', f: [420, 800, 2400], bw: [70, 85, 125], d: 1.00 },
    O:  { t: 'v', f: [570, 840, 2410], bw: [75, 90, 130], d: 1.08 },
    u:  { t: 'v', f: [310, 870, 2240], bw: [60, 80, 120], d: 0.96 },
    U:  { t: 'v', f: [440, 1020, 2240], bw: [70, 90, 130], d: 0.92 },
    y:  { t: 'v', f: [300, 1880, 2380], bw: [60, 85, 125], d: 0.96 },
    oe: { t: 'v', f: [370, 1520, 2200], bw: [65, 85, 125], d: 0.98 },
    eu: { t: 'v', f: [480, 1300, 2300], bw: [70, 90, 130], d: 1.00 },
    '@':{ t: 'v', f: [500, 1500, 2500], bw: [80, 100, 140], d: 0.80 },
    er: { t: 'v', f: [500, 1320, 1650], bw: [75, 95, 130], d: 0.95 },
    ii: { t: 'v', f: [330, 1600, 2500], bw: [70, 95, 130], d: 0.90 },

    /* 塞音 (Stops) */
    p:  { t: 'stop', place: 'lab', voiced: 0 },
    b:  { t: 'stop', place: 'lab', voiced: 1 },
    t:  { t: 'stop', place: 'alv', voiced: 0 },
    d:  { t: 'stop', place: 'alv', voiced: 1 },
    k:  { t: 'stop', place: 'vel', voiced: 0 },
    g:  { t: 'stop', place: 'vel', voiced: 1 },
    q:  { t: 'stop', place: 'glo', voiced: 0 },
    ph: { t: 'stop', place: 'lab', voiced: 0, asp: 1 },
    th: { t: 'stop', place: 'alv', voiced: 0, asp: 1 },
    kh: { t: 'stop', place: 'vel', voiced: 0, asp: 1 },
    rt: { t: 'stop', place: 'retro', voiced: 0 },
    rd: { t: 'stop', place: 'retro', voiced: 1 },

    /* 擦音 (Fricatives) */
    f:  { t: 'fric', place: 'lab', voiced: 0 },
    v:  { t: 'fric', place: 'lab', voiced: 1 },
    T:  { t: 'fric', place: 'den', voiced: 0 },
    D:  { t: 'fric', place: 'den', voiced: 1 },
    s:  { t: 'fric', place: 'alv', voiced: 0 },
    z:  { t: 'fric', place: 'alv', voiced: 1 },
    S:  { t: 'fric', place: 'post', voiced: 0 },
    Z:  { t: 'fric', place: 'post', voiced: 1 },
    x:  { t: 'fric', place: 'vel', voiced: 0 },
    G:  { t: 'fric', place: 'vel', voiced: 1 },
    X:  { t: 'fric', place: 'uvu', voiced: 0 },
    h:  { t: 'fric', place: 'glo', voiced: 0 },
    H:  { t: 'fric', place: 'pha', voiced: 0 },

    /* 塞擦音 (Affricates) */
    ts: { t: 'aff', place: 'alv', voiced: 0 },
    dz: { t: 'aff', place: 'alv', voiced: 1 },
    tsh:{ t: 'aff', place: 'alv', voiced: 0, asp: 1 },
    C:  { t: 'aff', place: 'post', voiced: 0 },
    J:  { t: 'aff', place: 'post', voiced: 1 },
    tc: { t: 'aff', place: 'pal', voiced: 0 },
    dj: { t: 'aff', place: 'pal', voiced: 1 },
    tch:{ t: 'aff', place: 'pal', voiced: 0, asp: 1 },

    /* 鼻音 (Nasals) */
    m:  { t: 'nas', place: 'lab' },
    n:  { t: 'nas', place: 'alv' },
    N:  { t: 'nas', place: 'vel' },
    Y:  { t: 'nas', place: 'pal' },
    rn: { t: 'nas', place: 'retro' },

    /* 流音 / 滑音 (Liquids / glides) */
    l:  { t: 'liq', f: [360, 1300, 2700], bw: [60, 90, 130] },
    L:  { t: 'liq', f: [360, 1100, 2300], bw: [60, 90, 130] },
    r:  { t: 'liq', f: [420, 1300, 1600], bw: [60, 90, 130] },
    rr: { t: 'liq', f: [420, 1250, 1600], bw: [60, 90, 130], trill: 1 },
    rl: { t: 'liq', f: [380, 1250, 1900], bw: [60, 90, 130] },
    j:  { t: 'glide', f: [300, 2200, 2900], bw: [60, 85, 120] },
    w:  { t: 'glide', f: [320, 800, 2300], bw: [60, 80, 120] }
  };

  var FRIC_C = { lab: 1450, den: 2100, alv: 5750, post: 3800, retro: 3100, pal: 6000, vel: 4300, uvu: 1450, pha: 900, glo: 2400 };
  var BURST_C = { lab: 700, den: 1800, alv: 2600, post: 2200, retro: 1900, pal: 3000, vel: 1600, uvu: 900, glo: 500 };
  var NAS_F = { lab: [280, 1100, 2300], alv: [280, 1500, 2500], vel: [280, 1000, 2200], pal: [280, 1800, 2600], retro: [280, 1300, 2100] };

/* ------------------------------------------------------------------
   * v2 合成核心（2026-12 重写）（* v2 synthesis core (rewritten 2026-12)）
   * 旧版是「四级共振峰级联 + 全局归一」：每级 Q 很高，串联后低频峰值（* The old version used a four-stage formant cascade with global normalisation: each stage had a high Q, so in series the low-frequency peak）
   * 放大几千倍，全局归一化只按最大峰压制，结果元音糊成一片低频轰鸣、（* was amplified thousands of times; global normalisation only scaled by the largest peak, so vowels smeared into a low-frequency rumble and）
   * 辅音被压得几乎听不见，放到手机小喇叭上就是「一阵噪声 + 听不懂的音」。（* consonants were pushed almost out of hearing -- on a phone speaker "a burst of noise plus unintelligible sounds".）
   *
   * v2 改成：（* v2 works like this:）
   *   声源    Rosenberg 声门波（脉冲串，带抖动/气声）+ 白噪声（* Source   Rosenberg glottal wave (pulse train with jitter / breathiness) plus white noise）
   *   声道    三路并联二阶谐振器（每个共振峰独立、峰值归一到 1）（* Tract    three parallel second-order resonators (each formant independent, peak normalised to 1)）
   *   响度    每个音素段内单独归一到目标 RMS，音节之间不会互相压制（* Loudness each phoneme segment normalised to a target RMS on its own, so syllables do not suppress each other）
   *   输出    差分辐射补偿 + 峰值归一 + 软限幅（* Output   differentiated radiation compensation + peak normalisation + soft limiting）
   * 参数全部按 22.05 kHz 计算，块状更新系数（每 32 样本），不会失稳。（* All parameters are computed at 22.05 kHz with block-updated coefficients (every 32 samples), so they never go unstable.）
   * ------------------------------------------------------------------ */

  /* 二阶谐振器：极点 r*e^{±jθ}，峰值增益归一到 1 (Second-order resonator: poles at r*e^{±jθ}, peak gain normalised to 1) */
  function Reson() {
    this.y1 = 0; this.y2 = 0;
    this.b1 = 0; this.b2 = 0; this.a0 = 0;
  }
  Reson.prototype.coef = function (f, bw) {
    f = Math.max(80, Math.min(f, SR * 0.45));
    bw = Math.max(45, Math.min(bw, 900));
    var r = Math.exp(-PI * bw / SR);
    var th = 2 * PI * f / SR;
    var b1 = 2 * r * Math.cos(th), b2 = -r * r;
    /* 注意：这里刻意不把峰值增益归一到 1。 (Note: the peak gain is deliberately not normalised to 1 here.)
       声门波本身是 -12 dB/oct，到 2 kHz 已经衰减约 32 dB；（The glottal wave itself is -12 dB/oct, already down about 32 dB by 2 kHz;）
       如果共振峰不提供 +30~40 dB 的提升，输出就只剩低频轰鸣 ——（without +30~40 dB of formant gain the output is just a low-frequency rumble --）
       正是旧版听起来「不是语言」的根本原因。（which is exactly why the old version did not sound like speech.）
       取 a0 = 1 - r 时，谐振器峰值增益约 1/(1-r)≈100（40 dB），（With a0 = 1 - r the resonator peak gain is about 1/(1-r)≈100 (40 dB),）
       刚好把 F1/F2/F3 抬回来，各路的相对大小由 amp 控制。（which lifts F1/F2/F3 back into place, with amp setting each path's relative level.） */
    this.b1 = b1; this.b2 = b2; this.a0 = (1 - r) * 24;
  };
  Reson.prototype.step = function (x) {
    var y = this.a0 * x + this.b1 * this.y1 + this.b2 * this.y2;
    this.y2 = this.y1; this.y1 = y;
    return y;
  };
  Reson.prototype.reset = function () { this.y1 = 0; this.y2 = 0; };

  /* 二阶带通（噪声整形，直流归零） (Second-order band-pass (noise shaping, DC removed)) */
  function Band(center, q) { this.set(center, q); }
  Band.prototype.set = function (c, q) {
    c = Math.max(120, Math.min(c, SR * 0.44));
    var bw = Math.max(60, c / Math.max(0.6, q));
    var r = Math.exp(-PI * bw / SR), th = 2 * PI * c / SR;
    var b1 = 2 * r * Math.cos(th), b2 = -r * r;
    this.b1 = b1; this.b2 = b2; this.a0 = (1 - r) * 1.2;
    if (this.y1 === undefined) { this.y1 = 0; this.y2 = 0; }
  };
  Band.prototype.step = function (x) {
    var y = this.a0 * x + this.b1 * this.y1 + this.b2 * this.y2;
    this.y2 = this.y1; this.y1 = y;
    return y;
  };

  /* 目标共振峰：元音/流音/滑音取自身；其余给出过渡目标 (Target formants: vowels/liquids/glides use their own; the rest provide transition targets) */
  function targets(ph, voice) {
    var k = voice.vt;
    var out = { f: [500 * k, 1500 * k, 2500 * k], bw: [70, 90, 130], voiced: 1, nas: 0, amp: [1, 0.55, 0.30] };
    if (!ph) return out;
    if (ph.t === 'v' || ph.t === 'liq' || ph.t === 'glide') {
      out.f = [ph.f[0] * k, ph.f[1] * k, ph.f[2] * k];
      out.bw = [ph.bw[0] * 0.75, ph.bw[1] * 0.75, ph.bw[2] * 0.75];   // 收窄共振峰=字更清楚 (Narrower formants = clearer words)
      out.voiced = 1;
      out.amp = ph.t === 'v' ? [0.50, 30.0, 38.0] : [0.50, 23.0, 31.0];
    } else if (ph.t === 'nas') {
      var nf = NAS_F[ph.place] || NAS_F.alv;
      out.f = [nf[0] * k, nf[1] * k, nf[2] * k];
      out.bw = [110, 220, 320];
      out.voiced = 1; out.nas = 1;
      out.amp = [0.8, 0.12, 0.06];
    } else if (ph.t === 'fric') {
      var fc = FRIC_C[ph.place] || 3000;
      out.f = [fc * 0.95, Math.min(fc * 1.25, SR * 0.44), 3300];
      out.bw = [320, 560, 640];
      out.voiced = ph.voiced ? 1 : 0;
      out.amp = [1.0, 1.35, 1.8];
    } else if (ph.t === 'stop') {
      var bc = BURST_C[ph.place] || 2000;
      out.f = [Math.min(bc, 1200) * k, bc, Math.min(bc * 1.5, SR * 0.44)];
      out.bw = [160, 320, 420];
      out.voiced = ph.voiced;
      out.amp = [0.6, 0.5, 0.3];
    } else {
      out.f = [500 * k, 1500 * k, 2400 * k];
    }
    return out;
  }

  /* ---------------- 合成器 ---------------- (---------------- synthesiser ----------------) */
  function Synth(voice, lang) {
    this.v = voice;
    this.lang = lang || {};
    this.rnd = mulberry32((voice.seed ^ 0x9E3779B9) >>> 0);
    this.r = [new Reson(), new Reson(), new Reson()];
    this.noiseBand = new Band(3000, 2.0);
    this.aspBand = new Band(2200, 1.4);
    this.phase = 0;      // 声门相位 0..1 (Glottal phase 0..1)
    this.hp = 0;         // 声门波一阶低通状态（频谱倾斜） (First-order low-pass state of the glottal wave (spectral tilt))
    this.gprev = 0;      // 上一采样的声门流量（用来取导数） (Glottal flow of the previous sample (used to take the derivative))
    this.am = 1;         // 当前周期幅度（抖动） (Current cycle amplitude (jitter))
    this.samples = [];
    this.total = 0;
    this.f0 = voice.f0;
    this.cur = { f: [500, 1500, 2500], bw: [70, 90, 130] };
    for (var i = 0; i < 3; i++) {
      this.r[i].coef(this.cur.f[i], this.cur.bw[i]);
    }
  }

  /* 一个样本的声门波（Rosenberg 型），返回 0..1 的流量值 (One sample of the Rosenberg glottal wave; returns the 0..1 flow value) */
  Synth.prototype.glottal = function (f0) {
    var period = SR / Math.max(60, f0);
    this.phase += 1 / period;
    if (this.phase >= 1) {
      this.phase -= 1;
      this.am = 1 + (this.rnd() - 0.5) * (this.v.jitter * 6 + 0.02);
    }
    var p = this.phase, Tp = 0.45, Tn = 0.16, g;
    if (p < Tp) g = 0.5 * (1 - Math.cos(PI * p / Tp));
    else if (p < Tp + Tn) g = Math.cos(PI * (p - Tp) / (2 * Tn));
    else g = 0;
    /* 用「声门流量导数」做激励：闭合瞬间的快速下落才有高频谐波。 (Excite with the derivative of glottal flow: only the fast drop at closure carries high harmonics.)
       旧版直接拿平滑的流量波形当激励，2 kHz 以上几乎没有能量，（The old version excited with the smooth flow waveform, which has almost no energy above 2 kHz,）
       再怎么加共振峰也只能听到低频嗡嗡声 —— 这是「不像语言」的主因。（so formant gain could only add a low hum -- the main reason it did not sound like speech.） */
    var d = (g - this.gprev);
    this.gprev = g;
    var kk = 0.55 + (1 - this.v.tilt) * 0.30;   // 声门频谱倾斜（越小越闷） (Glottal spectral tilt (smaller is duller))
    this.hp = this.hp * (1 - kk) + d * kk;
    var out = this.hp * this.am * 6.0;
    /* 白噪声不再每样本无脑叠加：挪到 render 里带包络，只在字头留一点气感 (White noise is no longer added unconditionally per sample: it moves into render with an envelope, leaving a hint of air at onsets only) */
    return out;
  };

  Synth.prototype.push = function (v) { this.samples.push(v); this.total++; };

  /* 渲染一段，然后按目标 RMS 归一，保证每个音素响度合理 (Render a segment, then normalise to the target RMS so every phoneme has sensible loudness) */
  function normSegment(buf, targetRms) {
    var n = buf.length, i, acc = 0, peak = 0;
    for (i = 0; i < n; i++) { acc += buf[i] * buf[i]; }
    var rms = Math.sqrt(acc / Math.max(1, n));
    var g = rms > 1e-7 ? targetRms / rms : 0;
    if (g > 60) g = 60;
    for (i = 0; i < n; i++) {
      buf[i] = buf[i] * g;
      var a = Math.abs(buf[i]);
      if (a > peak) peak = a;
    }
    if (peak > 1.25) { var g2 = 1.25 / peak; for (i = 0; i < n; i++) buf[i] *= g2; }
    return buf;
  }

  /* 渲染一个音素；dur 毫秒 (Render one phoneme; dur in milliseconds) */
  Synth.prototype.render = function (ph, durMs, opt) {
    opt = opt || {};
    var v = this.v;
    var n = Math.max(2, Math.round(durMs * SR / 1000));
    var type = ph ? ph.t : 'v';
    var tg = targets(ph, v);
    var i, j;

    /* ---- 塞音：闭合 + 爆破 + 送气 ---- (---- stops: closure + burst + aspiration ----) */
    if (type === 'stop') {
      var clo = Math.round(n * 0.26), bur = Math.max(4, Math.round(n * 0.24));
      var asp = n - clo - bur;
      for (i = 0; i < clo; i++) this.push(0);
      var bc = BURST_C[(ph && ph.place) || 'alv'] || 2000;
      this.noiseBand.set(bc, 1.3);
      var burst = new Array(bur);
      for (i = 0; i < bur; i++) {
        var env = Math.sin(PI * (i + 0.5) / bur);
        burst[i] = this.noiseBand.step((this.rnd() - 0.5) * 2) * env;
      }
      normSegment(burst, 0.13);
      for (i = 0; i < bur; i++) this.push(burst[i]);

      var f0s = opt.f0 || this.f0;
      if (ph && ph.asp) {
        this.aspBand.set(((opt.nextF1 || 700) * 1.5), 1.8);
        var ah = new Array(Math.max(1, asp));
        for (i = 0; i < ah.length; i++) {
          var aa = Math.max(0, 1 - i / ah.length);
          ah[i] = this.aspBand.step((this.rnd() - 0.5) * 2) * aa;
        }
        normSegment(ah, 0.048);
        for (i = 0; i < ah.length; i++) this.push(ah[i]);
      } else if (ph && ph.voiced && asp > 0) {
        var bv = new Array(asp);
        for (i = 0; i < asp; i++) {
          var s0 = this.glottal(f0s);
          bv[i] = this.r[0].step(s0) * 0.8 + this.r[1].step(s0) * 0.3;
        }
        normSegment(bv, 0.075);
        for (i = 0; i < asp; i++) this.push(bv[i]);
      } else {
        for (i = 0; i < Math.max(0, asp); i++) this.push(0);
      }
      return;
    }

    /* ---- 塞擦：短闭合 + 摩擦 ---- (---- affricates: short closure + friction ----) */
    if (type === 'aff') {
      var c2 = Math.round(n * 0.16), f2 = n - c2;
      for (i = 0; i < c2; i++) this.push(0);
      this.noiseBand.set(FRIC_C[(ph && ph.place) || 'alv'] || 4000, 1.7);
      var af = new Array(Math.max(1, f2));
      for (i = 0; i < af.length; i++) {
        var e2 = Math.min(1, i / 6) * Math.min(1, (af.length - i) / 8);
        af[i] = this.noiseBand.step((this.rnd() - 0.5) * 2) * e2;
        if (ph && ph.voiced) af[i] += this.r[0].step(this.glottal(opt.f0 || this.f0)) * 0.35 * e2;
      }
      normSegment(af, 0.085);
      for (i = 0; i < af.length; i++) this.push(af[i]);
      return;
    }

    /* ---- 其余：并联共振峰逐样本合成 ---- (---- the rest: parallel formants synthesised per sample ----) */
    var f0a = opt.f0a || opt.f0 || this.f0;
    var f0b = (opt.f0b !== undefined ? opt.f0b : (opt.f0 || this.f0));
    var gain = opt.gain || 1;
    var voiced = tg.voiced ? 1 : 0;
    var noiseAmt = (type === 'fric') ? ((fricPL === 'alv' || fricPL === 'post') ? 1.05 : 0.72) : (type === 'nas' ? 0.004 : 0);
    var fricPL = (ph && ph.place) || 'alv';
    if (type === 'fric') this.noiseBand.set(FRIC_C[fricPL] || 3000, (fricPL === 'alv' || fricPL === 'post') ? 4.2 : 3.0);

    var A = tg.amp || [1, 0.55, 0.3];
    var fStart = [this.cur.f[0], this.cur.f[1], this.cur.f[2]];
    var bwStart = [this.cur.bw[0], this.cur.bw[1], this.cur.bw[2]];
    var coef = this.r;
    var buf = new Array(n);
    var BLOCK = 32;

    for (i = 0; i < n; i++) {
      var t = i / n;
      if (i % BLOCK === 0) {
        for (j = 0; j < 3; j++) {
          var fT = fStart[j] + (tg.f[j] - fStart[j]) * Math.min(1, t * 3.5 + 0.08);
          var bT = bwStart[j] + (tg.bw[j] - bwStart[j]) * Math.min(1, t * 3.5 + 0.08);
          var sm = Math.min(1, (BLOCK / 2) / 60);
          this.cur.f[j] += (fT - this.cur.f[j]) * 0.55;
          this.cur.bw[j] += (bT - this.cur.bw[j]) * 0.55;
          coef[j].coef(this.cur.f[j], this.cur.bw[j]);
        }
      }
      var src = 0;
      if (voiced) src += this.glottal(f0a + (f0b - f0a) * t);
      /* 气声只给字头一点：t<0.3 处 0.0035，之后衰减到 0.0008。 (Breathiness only at the onset: 0.0035 for t<0.3, decaying to 0.0008.)
         慢速朗读时音节变长，以前满段白噪会被拉长放大成整片嘶声。（At slow speeds syllables get longer, and the old full-segment noise stretched into a sheet of hiss.） */
      if (voiced && this.lang.breathy) {
        var bEnv = t < 0.22 ? 0.0020 * (1 - t / 0.22) : 0;   // 只在字头一瞬，不再全程嘶嘶 (Just an instant at the onset instead of hissing throughout)
        src += (this.rnd() - 0.5) * bEnv;
      }
      if (noiseAmt) src += this.noiseBand.step((this.rnd() - 0.5) * 2) * noiseAmt;
      var y = coef[0].step(src) * A[0] + coef[1].step(src) * A[1] + coef[2].step(src) * A[2];
      buf[i] = y;
    }

    var targetRms = type === 'v' ? 0.155 : (type === 'liq' || type === 'glide') ? 0.115 :
      type === 'nas' ? 0.070 : 0.058;
    normSegment(buf, targetRms);

    /* 每个音节改成拱形包络（起-落），而不是「满幅平台 + 两端淡入淡出」。 (Each syllable now uses an arched envelope (rise and fall) instead of "full-level plateau with fades at both ends".)
       人说话本来就是一个字一个响度峰，平台段听感发死，还会把整段的底噪一起摊平放大。（Speech is one loudness peak per syllable; a plateau sounds dead and also flattens and amplifies the segment's noise floor.） */
    for (i = 0; i < n; i++) {
      var e = 0.58 + 0.42 * Math.sin(PI * (i + 0.5) / n);
      this.push(buf[i] * e * gain);
    }
  };

  /* 停顿（毫秒） (Pause (milliseconds)) */
  Synth.prototype.silence = function (ms) {
    var n = Math.round(ms * SR / 1000);
    for (var i = 0; i < n; i++) this.push(0);
  };

  /* 归一化 + 淡入淡出 + 辐射补偿（一阶差分，适度） (Normalise + fade in/out + radiation compensation (first-order difference, moderate)) */
  function finish(samples) {
    var n = samples.length, i, x;
    var out = new Float32Array(n);
    /* 一阶预加重（≈ +6 dB/oct）：把声门源 -12 dB/oct 的倾斜补回一部分； (First-order pre-emphasis (~ +6 dB/oct): restores part of the glottal source's -12 dB/oct tilt;)
       剩下不足的部分由共振峰各路的 amp 补齐（F2/F3 比 F1 高十几 dB）。（The remaining shortfall comes from each formant path's amp (F2/F3 sit ten-odd dB above F1).） */
    var p1 = 0, hp = 0, hpIn = 0, lp = 0;
    for (i = 0; i < n; i++) {
      x = samples[i];
      out[i] = x - 0.60 * p1;      // 预加重：补回声门源 -12dB/oct 的倾斜      // 预加重（比 0.48 收敛，减少嘶声） (Pre-emphasis: restores the -12 dB/oct tilt of the glottal source      // pre-emphasis (converges better than 0.48, less hiss))
      p1 = x;
    }
    /* 90 Hz 一阶高通：去掉低频嗡嗡，低频压掉后中高频才显出来 (90 Hz first-order high-pass: removes low-frequency rumble so the mids and highs come through) */
    var xprev = 0;
    for (i = 0; i < n; i++) {
      hpIn = out[i];
      hp = 0.952 * (hp + hpIn - xprev);
      xprev = hpIn;
      out[i] = hp;
    }
    /* 7.2 kHz 一阶低通：压掉摩擦噪声里的刺耳部分 (7.2 kHz first-order low-pass: removes the harshest part of the friction noise) */
    /* 两级一阶低通串成 ≈ -12 dB/oct：人声 5 kHz 以上本来就该快速滚降， (Two first-order low-passes in series make ~ -12 dB/oct: a voice should roll off quickly above 5 kHz, but)
       单级太缓，3–5 kHz 留了太多能量，听感就是「沙」。（A single stage is too gentle and leaves too much energy at 3-5 kHz, which sounds gritty.） */
    var aLp = Math.exp(-2 * PI * 8200 / SR);
    for (i = 0; i < n; i++) {
      lp = (1 - aLp) * out[i] + aLp * lp;
      out[i] = lp;
    }
    /* 这里原来是两级串联低通（6kHz + 3.2kHz），相当于 -12dB/oct 从 3.2kHz 就开始砍。 (this used to be two cascaded low-passes (6kHz + 3.2kHz), i.e. -12dB/oct starting all the way down at 3.2kHz.)
       中文的 s / sh / x / c / z / j / q 能量全在 3.5–8kHz，被这一级整段砍掉，（The energy of Chinese s / sh / x / c / z / j / q sits entirely in 3.5-8 kHz and this stage cut all of it,）
       听感就是「闷、含糊、听不出字」——这是「说话含糊不清」的头号原因。（which sounded muffled and indistinct -- the number one cause of unclear speech.）
       改成 10.2kHz 浅低通只挡刺耳超高频，再用 3.5kHz 高频搁架把辅音抬回来。（It is replaced by a gentle 10.2 kHz low-pass for harsh ultrasonic content, plus a 3.5 kHz high shelf lifting the consonants back.） */
    var aLp2 = Math.exp(-2 * PI * 10200 / SR), lp2 = 0;
    var aSh = Math.exp(-2 * PI * 3500 / SR), sLp = 0;
    for (i = 0; i < n; i++) {
      lp2 = (1 - aLp2) * out[i] + aLp2 * lp2;
      sLp = (1 - aSh) * lp2 + aSh * sLp;
      out[i] = lp2 + (lp2 - sLp) * 0.95;     // 3.5kHz 以上约 +5.8dB (About +5.8 dB above 3.5 kHz)
    }
    var peak = 0;
    for (i = 0; i < n; i++) { var ab = Math.abs(out[i]); if (ab > peak) peak = ab; }
    /* 峰值从 0.90 收到 0.72，tanh 从 1.05 降到 0.80： (Peak lowered from 0.90 to 0.72, tanh from 1.05 to 0.80:)
       以前信号贴满幅，tanh 软削波自己就会生出奇次谐波，听着像「沙哑」。（The signal used to sit at full scale, so tanh soft clipping generated odd harmonics and sounded hoarse.） */
    /* 响度：以前峰值只到 0.66，实测手机外放只有 -36 dBFS，等于把细节全埋了。 (Loudness: the peak used to reach only 0.66, measured at -36 dBFS on a phone speaker, burying every detail.)
       现在推到接近满幅并用 tanh 软限幅，实测铃音/朗读都能听清。（It now runs near full scale with tanh soft limiting, and real tests hear both chimes and speech clearly.） */
    var g = peak > 1e-9 ? 1 / peak : 1;
    var tg = Math.tanh(1.15);
    for (i = 0; i < n; i++) {
      out[i] = Math.tanh(out[i] * g * 1.15) / tg * 0.97;
    }
    var fade = Math.min(Math.round(0.012 * SR), Math.floor(n / 4));
    for (i = 0; i < n; i++) {
      x = out[i];
      if (i < fade) x *= i / fade;
      if (i > n - fade) x *= (n - i) / fade;
      out[i] = x;
    }
    return out;
  }  /* ---------------- WAV ---------------- */
  function encodeWav(f32, sr) {
    sr = sr || SR;
    var n = f32.length;
    var buf = new ArrayBuffer(44 + n * 2);
    var dv = new DataView(buf);
    function ws(o, s) { for (var i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); }
    ws(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); ws(8, 'WAVE');
    ws(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    ws(36, 'data'); dv.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) {
      var s = Math.max(-1, Math.min(1, f32[i]));
      dv.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return buf;
  }

  global.MCTTS_CORE = {
    SR: SR, PH: P, deriveVoice: deriveVoice, hashStr: hashStr, Synth: Synth,
    finish: finish, encodeWav: encodeWav, mulberry32: mulberry32, codeOf: codeOf
  };
})(typeof window !== 'undefined' ? window : globalThis);
