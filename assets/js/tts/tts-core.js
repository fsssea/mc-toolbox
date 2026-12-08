/* MC工具箱 · 离线语音合成内核（声腔合成）
 * 纯 JS、零依赖、零音频素材：声音由代码现场算出来，不下载、不联网。
 * 采样 22.05 kHz 单声道，16 bit PCM。
 *
 * 结构：
 *   音色档案 voice  —— 由固定种子推出的一整套嗓音参数（基频、声道长度、气声、抖动…）
 *   音素表 PH       —— 共振峰目标 + 发声方式（元音 / 塞音 / 擦音 / 鼻音 / 流音 / 滑音）
 *   合成器 synth    —— 声门脉冲源 + 噪声源 → 四级共振峰级联 → 辐射补偿
 *   编码 wav        —— Float32 → 16 bit PCM WAV
 *
 * 没有用任何第三方语音库；音素数据与规则都写在 tts-*.js 里，可逐行核对。
 */
(function (global) {
  'use strict';

  var SR = 22050;
  var PI = Math.PI;

  /* ---------------- 随机数：同一个种子永远得到同一副嗓子 ---------------- */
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

  /* 音色档案：种子 → 参数。参数只跟种子有关，所以换版本、换设备只要种子不变，声音就不变。 */
  function deriveVoice(seed) {
    var r = mulberry32(seed >>> 0);
    var vt = 0.94 + r() * 0.14;                 // 声道长度：0.94 短亮 … 1.08 低沉
    var f0 = (108 + r() * 42) / vt;              // 基频，声道越长越低
    var breath = 0.05 + r() * 0.10;              // 气声
    var tilt = 0.55 + r() * 0.22;                // 声门脉冲频谱倾斜
    var jitter = 0.010 + r() * 0.014;            // 周期抖动
    var shimmer = 0.05 + r() * 0.10;             // 幅度抖动
    var rate = 0.90 + r() * 0.16;                // 语速
    var formantGain = 1.0 + r() * 0.12;
    var id = 'MK-' + codeOf(seed % 1048576, 4) + '-' + codeOf(Math.floor(seed / 1048576) % 1048576, 4);
    return {
      seed: seed >>> 0, id: id, f0: Math.round(f0), vt: vt, breath: breath, tilt: tilt,
      jitter: jitter, shimmer: shimmer, rate: rate, formantGain: formantGain
    };
  }

  /* ---------------- 音素表 ----------------
   * v 元音：f = F1..F3，bw = 带宽
   * stop 塞音：place 部位，voiced 是否浊，asp 送气
   * fric 擦音：place，voiced
   * nas 鼻音：place
   * liq 流音 / glide 滑音：f = F1..F3
   */
  var P = {
    /* 元音 */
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

    /* 塞音 */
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

    /* 擦音 */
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

    /* 塞擦音 */
    ts: { t: 'aff', place: 'alv', voiced: 0 },
    dz: { t: 'aff', place: 'alv', voiced: 1 },
    tsh:{ t: 'aff', place: 'alv', voiced: 0, asp: 1 },
    C:  { t: 'aff', place: 'post', voiced: 0 },
    J:  { t: 'aff', place: 'post', voiced: 1 },
    tc: { t: 'aff', place: 'pal', voiced: 0 },
    dj: { t: 'aff', place: 'pal', voiced: 1 },
    tch:{ t: 'aff', place: 'pal', voiced: 0, asp: 1 },

    /* 鼻音 */
    m:  { t: 'nas', place: 'lab' },
    n:  { t: 'nas', place: 'alv' },
    N:  { t: 'nas', place: 'vel' },
    Y:  { t: 'nas', place: 'pal' },
    rn: { t: 'nas', place: 'retro' },

    /* 流音 / 滑音 */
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

  /* 四级共振峰级联（Klatt 型两点极点），每个音素只给目标，样本级平滑过渡 */
  function FormantBank() {
    this.f = [500, 1500, 2500, 3400];
    this.bw = [80, 100, 140, 200];
    this.z1 = [0, 0, 0, 0]; this.z2 = [0, 0, 0, 0];
    this.a = [1, 1, 1, 1]; this.b = [0, 0, 0, 0]; this.c = [0, 0, 0, 0];
    this.set(500, 1500, 2500, 3400, 80, 100, 140, 200);
  }
  FormantBank.prototype.set = function (f1, f2, f3, f4, b1, b2, b3, b4) {
    var F = [f1, f2, f3, f4], B = [b1, b2, b3, b4];
    for (var i = 0; i < 4; i++) {
      var r = Math.exp(-PI * B[i] / SR);
      var th = 2 * PI * Math.min(F[i], SR * 0.46) / SR;
      var b = 2 * r * Math.cos(th), c = -r * r, a = 1 - b - c;
      this.b[i] = b; this.c[i] = c; this.a[i] = a;
    }
  };
  FormantBank.prototype.step = function (x) {
    var y = x;
    for (var i = 0; i < 4; i++) {
      var o = this.a[i] * y + this.b[i] * this.z1[i] + this.c[i] * this.z2[i];
      this.z2[i] = this.z1[i]; this.z1[i] = o;
      y = o;
    }
    return y;
  };

  /* 一阶带通（噪声整形用） */
  function Band(center, q) { this.set(center, q); }
  Band.prototype.set = function (c, q) {
    c = Math.min(c, SR * 0.45);
    var r = Math.exp(-PI * (c / (2 * q)) / SR);
    var th = 2 * PI * c / SR;
    this.b = 2 * r * Math.cos(th); this.c = -r * r; this.a = 1 - this.b - this.c;
    this.z1 = 0; this.z2 = 0;
  };
  Band.prototype.step = function (x) {
    var y = this.a * x + this.b * this.z1 + this.c * this.z2;
    this.z2 = this.z1; this.z1 = y;
    return y;
  };

  /* ---------------- 合成 ---------------- */
  function Synth(voice, lang) {
    this.v = voice;
    this.lang = lang || {};
    this.rnd = mulberry32(voice.seed ^ 0x9E3779B9);
    this.bank = new FormantBank();
    this.noiseBand = new Band(3000, 2.0);
    this.aspBand = new Band(2200, 1.4);
    this.phase = 0;             // 0..1 声门相位
    this.gl = 1;                // 声门脉冲幅度（每个周期重置）
    this.lastGlot = 0;
    this.samples = [];
    this.total = 0;
    this.f0 = voice.f0;
  }

  /* 声门脉冲：Rosenberg 型流量导数，带轻微抖动与气声 */
  Synth.prototype.glottal = function (period) {
    this.phase += 1 / period;
    if (this.phase >= 1) {
      this.phase -= 1;
      var j = 1 + (this.rnd() - 0.5) * this.v.jitter * 2;
      return { start: true, amp: j };
    }
    return { start: false, amp: 0 };
  };

  /* 一个样本的声源：返回激励值 */
  Synth.prototype.excite = function (voiced, noiseAmt, f0) {
    var exc = 0;
    if (voiced) {
      var T = SR / f0;
      this.phase += 1 / T;
      if (this.phase >= 1) { this.phase -= 1; this.gl = 1 + (this.rnd() - 0.5) * this.v.shimmer; }
      else this.gl *= 0.999;
      // 三角近似声门波 + 轻微低通（频谱倾斜）
      var p = this.phase;
      var g = p < 0.6 ? (1 - p / 0.6) : -0.35 * (1 - (p - 0.6) / 0.4);
      exc = g * this.gl * (0.6 + this.v.tilt * 0.4);
      if (this.lang.breathy) exc += (this.rnd() - 0.5) * 0.06;
    }
    if (noiseAmt > 0) exc += (this.rnd() - 0.5) * 2 * noiseAmt;
    return exc;
  };
  Synth.prototype.push = function (v) { this.samples.push(v); this.total++; };

  /* 目标共振峰：元音取自身；辅音取部位相关的过渡目标 */
  function targets(ph, prevF, voice) {
    var k = voice.vt, g = voice.formantGain;
    var out = { f: [500, 1500, 2500, 3400], bw: [80, 100, 140, 200] };
    if (!ph) return out;
    if (ph.t === 'v') {
      out.f = [ph.f[0] * k, ph.f[1] * k, ph.f[2] * k, 3400 * k];
      out.bw = [ph.bw[0], ph.bw[1], ph.bw[2], 220];
      out.g = g; out.voiced = 1; out.nas = 0;
    } else if (ph.t === 'liq' || ph.t === 'glide') {
      out.f = [ph.f[0] * k, ph.f[1] * k, ph.f[2] * k, 3400 * k];
      out.bw = [ph.bw[0], ph.bw[1], ph.bw[2], 220];
      out.voiced = 1;
    } else if (ph.t === 'nas') {
      var nf = NAS_F[ph.place] || NAS_F.alv;
      out.f = [nf[0] * k, nf[1] * k, nf[2] * k, 3200 * k];
      out.bw = [90, 160, 220, 260];
      out.voiced = 1; out.nas = 1;
    } else if (ph.t === 'stop') {
      var c = BURST_C[ph.place] || 2000;
      out.f = [300, c * 0.9, c * 1.5, 3400];
      out.bw = [90, 200, 260, 300];
      out.voiced = ph.voiced;
    } else if (ph.t === 'fric' || ph.t === 'aff') {
      var fc = FRIC_C[ph.place] || 3000;
      out.f = [320, fc * 0.85, fc * 1.35, 3600];
      out.bw = [90, 220, 300, 320];
      out.voiced = ph.voiced;
    }
    return out;
  }

  /* 渲染一个音素；dur 毫秒 */
  Synth.prototype.render = function (ph, durMs, opt) {
    opt = opt || {};
    var v = this.v, k = v.vt;
    var n = Math.max(1, Math.round(durMs * SR / 1000));
    var tg = targets(ph, null, v);
    var bank = this.bank;
    var i;
    var type = ph ? ph.t : 'v';

    // 平滑：元音/流音 18ms，辅音 8ms（过渡更利落）
    var tau = (type === 'v' || type === 'liq' || type === 'glide') ? 0.016 : 0.007;
    var alpha = 1 - Math.exp(-1 / (tau * SR));

    if (type === 'stop') {
      var clo = Math.round(n * 0.42), bur = Math.max(2, Math.round(n * 0.16)), asp = n - clo - bur;
      // 闭合
      bank.set(tg.f[0], tg.f[1], tg.f[2], tg.f[3], tg.bw[0], tg.bw[1], tg.bw[2], tg.bw[3]);
      for (i = 0; i < clo; i++) this.push(0);
      // 爆破：短噪声，部位决定频谱重心
      var bc = BURST_C[ph.place] || 2000;
      this.noiseBand.set(bc, 1.1);
      for (i = 0; i < bur; i++) {
        var env = Math.sin(PI * i / bur);
        this.push(this.noiseBand.step((this.rnd() - 0.5) * 2) * env * 0.55);
      }
      // 送气 / 浊音过渡
      var f0 = opt.f0 || this.f0;
      if (ph.asp) {
        this.aspBand.set((opt.nextF1 || 700) * 1.4, 1.6);
        for (i = 0; i < asp; i++) {
          var aa = Math.max(0, 1 - i / asp);
          this.push(this.aspBand.step((this.rnd() - 0.5) * 2) * aa * 0.28);
        }
      } else if (ph.voiced) {
        bank.set(tg.f[0], tg.f[1], tg.f[2], tg.f[3], tg.bw[0] + 40, tg.bw[1], tg.bw[2], tg.bw[3]);
        for (i = 0; i < asp; i++) {
          var e2 = this.excite(1, 0, f0);
          this.push(bank.step(e2) * 0.55);
        }
      } else {
        for (i = 0; i < asp; i++) this.push(0);
      }
      return;
    }

    if (type === 'aff') {
      // 塞擦：先闭合，再擦
      var c2 = Math.round(n * 0.18), f2 = n - c2;
      for (i = 0; i < c2; i++) this.push(0);
      this.noiseBand.set(FRIC_C[ph.place] || 4000, 1.6);
      var f0b = opt.f0 || this.f0;
      for (i = 0; i < f2; i++) {
        var env2 = Math.min(1, i / 8) * Math.min(1, (f2 - i) / 10);
        var nz = this.noiseBand.step((this.rnd() - 0.5) * 2) * env2 * 0.42;
        if (ph.voiced) nz += bank.step(this.excite(1, 0, f0b)) * 0.25;
        this.push(nz);
      }
      return;
    }

    // 逐样本：共振峰朝目标插值
    var f0a = (opt.f0a || opt.f0 || this.f0), f0b = (opt.f0b || opt.f0 || this.f0);
    var gain = opt.gain || 1;
    var fStart = [bank.f[0], bank.f[1], bank.f[2], bank.f[3]];
    var fEnd = tg.f;
    var bwEnd = tg.bw;
    var voicedAmt = tg.voiced ? 1 : 0;
    var noiseAmt = (type === 'fric' || type === 'aff') ? 0.9 : (type === 'nas' ? 0.02 : 0);
    if (type === 'fric') {
      this.noiseBand.set(FRIC_C[ph.place] || 3000, 1.9);
    }
    var baseGain = type === 'v' ? 0.95 : (type === 'liq' || type === 'glide') ? 0.80 : type === 'nas' ? 0.58 : 0.42;

    for (i = 0; i < n; i++) {
      var t = i / n;
      var ff = [
        fStart[0] + (fEnd[0] - fStart[0]) * Math.min(1, t * 4 + 0.1),
        fStart[1] + (fEnd[1] - fStart[1]) * Math.min(1, t * 4 + 0.1),
        fStart[2] + (fEnd[2] - fStart[2]) * Math.min(1, t * 4 + 0.1),
        fStart[3] + (fEnd[3] - fStart[3]) * Math.min(1, t * 4 + 0.1)
      ];
      bank.f[0] += (ff[0] - bank.f[0]) * alpha;
      bank.f[1] += (ff[1] - bank.f[1]) * alpha;
      bank.f[2] += (ff[2] - bank.f[2]) * alpha;
      bank.f[3] += (ff[3] - bank.f[3]) * alpha;
      bank.bw[0] += (bwEnd[0] - bank.bw[0]) * alpha;
      bank.bw[1] += (bwEnd[1] - bank.bw[1]) * alpha;
      bank.bw[2] += (bwEnd[2] - bank.bw[2]) * alpha;
      bank.bw[3] += (bwEnd[3] - bank.bw[3]) * alpha;
      bank.set(bank.f[0], bank.f[1], bank.f[2], bank.f[3], bank.bw[0], bank.bw[1], bank.bw[2], bank.bw[3]);

      var env = Math.min(1, i / 14) * Math.min(1, (n - i) / 16);
      var src = 0;
      if (voicedAmt) src += this.excite(1, 0, f0a + (f0b - f0a) * t) * baseGain;
      if (noiseAmt) {
        var ni = this.noiseBand.step((this.rnd() - 0.5) * 2);
        src += ni * noiseAmt * (ph.t === 'fric' ? 0.5 : 0.2);
      }
      var y = bank.step(src) * env * gain;
      this.push(y);
    }
  };

  /* 停顿（毫秒） */
  Synth.prototype.silence = function (ms) {
    var n = Math.round(ms * SR / 1000);
    for (var i = 0; i < n; i++) this.push(0);
  };

  /* 归一化 + 淡入淡出 + 轻微高通（辐射补偿） */
  function finish(samples) {
    var n = samples.length;
    var peak = 0, i, x;
    // 辐射补偿：一阶差分
    var out = new Float32Array(n);
    var prev = 0;
    for (i = 0; i < n; i++) {
      x = samples[i];
      out[i] = x - 0.55 * prev;
      prev = x;
    }
    for (i = 0; i < n; i++) { var a = Math.abs(out[i]); if (a > peak) peak = a; }
    var g = peak > 1e-6 ? 0.90 / peak : 1;
    var fade = Math.min(Math.round(0.012 * SR), Math.floor(n / 4));
    for (i = 0; i < n; i++) {
      x = out[i] * g;
      if (i < fade) x *= i / fade;
      if (i > n - fade) x *= (n - i) / fade;
      out[i] = x;
    }
    return out;
  }

  /* ---------------- WAV ---------------- */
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
