/* 渲染档位：先量这台机器能吃多重，再决定画多细。 (Render tier: first measure how much this machine can take, then decide how detailed to draw.)
 *
 * 为什么不是「按系统分」：同一台安卓里，有的机器是真 GPU，有的是 WebView 退回软件渲染，（* Why not classify by system: on Android one device has a real GPU while another falls back to software WebGL,）
 * 光看 Android 11 / Windows 10 分不出来。所以这里探的是——（* and Android 11 versus Windows 10 says nothing. So what is probed here is:）
 *   WebGL 版本、显卡（渲染器）名字、最大纹理尺寸、CPU 核数、内存、屏幕像素。（* WebGL version, GPU (renderer) name, max texture size, CPU cores, memory, screen pixels.）
 * 判完之后给出三档之一：low / mid / high。档位只调「默认值」，不砍功能。（* The result is one of three tiers: low / mid / high. Tiers only change defaults and never remove features.）
 *
 * 三档实际差在这几处：（* The three tiers actually differ in these places:）
 *   画布分辨率比例（越小越快，画面会被拉大）、阴影贴图边长、水面倒影隔几帧画一次、（* canvas resolution scale (smaller is faster, the image gets stretched), shadow map size, water reflection interval in frames,）
 *   设备像素比上限（4K 屏上不按 DPR=3 去画）。（* device pixel ratio cap (no DPR=3 drawing on a 4K screen).）
 */
(function (root) {
  var NS = root.MCBE = root.MCBE || {};

  var TIERS = {
    low: {
      id: 'low', label: '低配',
      scale: 0.60, prCap: 1.0, shadow: 512, refl: 2,
      desc: '老机型 / 软件渲染：分辨率压到 6 成，阴影 512，倒影隔帧',
    },
    mid: {
      id: 'mid', label: '标准',
      scale: 0.85, prCap: 1.5, shadow: 1024, refl: 1,
      desc: '主流手机 / 核显：分辨率 8.5 成，阴影 1024，倒影每帧',
    },
    high: {
      id: 'high', label: '高画质',
      scale: 1.0, prCap: 2.0, shadow: 2048, refl: 1,
      desc: '独显 / 旗舰 GPU：满分辨率，阴影 2048',
    },
  };

  var cache = null;

  function judge(info) {
    var g = String(info.gpu || '').toLowerCase();
    /* 软件渲染最坑：看着能跑，其实全靠 CPU 一颗一颗画，必须最低档 (Software rendering is the worst: it looks like it runs but the CPU draws every pixel, so it must take the lowest tier) */
    if (/swiftshader|llvmpipe|softpipe|software|microsoft basic render/.test(g)) {
      return ['low', 'WebGL 现在跑在软件渲染上（没用上显卡）'];
    }
    if (/mali-4|mali-t[0-7]|powervr|videocore|adreno.*\b[2-5]\d\d\b|intel.*(hd|uhd) graphics (2|3|4|5)\d\d\b|geforce (8|9)\d\d/.test(g)) {
      return ['low', '显卡属于老一代'];
    }
    if (/rtx|geforce gtx|radeon rx|apple m\d|mali-g[78]|adreno.*\b(6[6-9]\d|7\d\d)\b|iris xe|arc\(tm\)|adreno.*\b7\d\d\b/.test(g)) {
      return ['high', '显卡属于新一代'];
    }
    if (info.cores && info.cores <= 4 && info.mem && info.mem <= 2) {
      return ['low', '核数和内存都偏小（' + info.cores + ' 核 / ' + info.mem + ' GB）'];
    }
    if (info.cores >= 8 && info.mem >= 6) {
      return ['high', '核数和内存都充足（' + info.cores + ' 核 / ' + info.mem + ' GB）'];
    }
    if (!info.webgl2) return ['mid', '只有 WebGL1，按标准档'];
    return ['mid', '按主流设备处理'];
  }

  function probe(force) {
    if (cache && !force) return cache;
    var info = {
      gpu: '', vendor: '', version: '', webgl2: false, maxTex: 0,
      cores: root.navigator ? (navigator.hardwareConcurrency || 0) : 0,
      mem: root.navigator ? (navigator.deviceMemory || 0) : 0,
      dpr: root.devicePixelRatio || 1,
      screen: [root.innerWidth || 0, root.innerHeight || 0],
      tier: 'mid', why: '', backend: 'unknown',
    };
    try {
      var c = document.createElement('canvas');
      c.width = 8; c.height = 8;
      var gl = c.getContext('webgl2');
      if (gl) info.webgl2 = true; else gl = c.getContext('webgl');
      if (gl) {
        info.version = String(gl.getParameter(gl.VERSION) || '');
        info.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0;
        var dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          info.gpu = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
          info.vendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '');
        }
        if (!info.gpu) info.gpu = String(gl.getParameter(gl.RENDERER) || '');
        var lose = gl.getExtension('WEBGL_lose_context');
        if (lose) { try { lose.loseContext(); } catch (e) {} }
      }
    } catch (e) { info.why = '探测失败：' + (e && e.message); }
    info.backend = backendOf(info.gpu);
    var r = judge(info);
    info.tier = r[0];
    if (!info.why) info.why = r[1];
    cache = info;
    return info;
  }

  function tierOf(name) {
    return TIERS[name] || TIERS.mid;
  }

  /* 认出浏览器底层用的是哪套图形接口。ANGLE 的显卡串里会写明： (Identify which graphics API the browser sits on. ANGLE's GPU string spells it out:)
     Vulkan / D3D11 / OpenGL / Metal / 软件模拟。这一项我们只能读，不能改 ——（Vulkan / D3D11 / OpenGL / Metal / software. This one is read-only for us --）
     WebView 里给什么接口就用什么，想要「强制 Vulkan」得写原生渲染器。（a WebView offers only what it offers; forcing Vulkan needs a native renderer.） */
  function backendOf(gpu) {
    var g = String(gpu || '');
    if (/swiftshader|llvmpipe|softpipe|software/i.test(g)) return 'software';
    if (/vulkan/i.test(g)) return 'vulkan';
    if (/d3d11|direct3d/i.test(g)) return 'd3d11';
    if (/metal/i.test(g)) return 'metal';
    if (/opengl|mesa/i.test(g)) return 'opengl';
    return 'unknown';
  }

  var BACK_LABEL = {
    vulkan: 'Vulkan', d3d11: 'Direct3D 11', opengl: 'OpenGL', metal: 'Metal',
    software: '软件模拟', unknown: '未知后端',
  };

  /* 优先从串里直接捞出型号：Adreno 610 / Mali-G52 / PowerVR GE8320 / RTX 4060 … (Prefer pulling the model straight out of the string: Adreno 610 / Mali-G52 / PowerVR GE8320 / RTX 4060 ...) */
  var MODELS = [
    /Adreno\s*\(?TM\)?\s*[0-9]{3}/i,
    /Mali-[A-Za-z]?[0-9]{2}[A-Za-z0-9-]*/i,
    /PowerVR\s+[A-Za-z0-9]+/i,
    /(?:GeForce|RTX|GTX)\s+[A-Za-z0-9 ]{2,20}/i,
    /Radeon\s+[A-Za-z0-9 ]{2,20}/i,
    /Intel[^,()]*Graphics[^,()]*/i,
    /Apple\s+(?:M|A)[0-9]+[A-Za-z ]*/i,
  ];

  function shortName(gpu) {
    var g = String(gpu || '');
    if (/swiftshader|llvmpipe|softpipe|software/i.test(g)) return '软件模拟（没用到显卡）';
    for (var mi = 0; mi < MODELS.length; mi++) {
      var hit = MODELS[mi].exec(g);
      if (hit) return hit[0].replace(/\s+/g, ' ').trim();
    }
    var s = g.replace(/^ANGLE\s*\(/i, '').replace(/\)\s*$/, '');
    /* 把一层层括号内容剥掉，只留厂商 / 型号这类有效信息 (Strip the nested parentheses and keep only useful details such as vendor and model) */
    for (var i = 0; i < 4 && s.indexOf('(') >= 0; i++) s = s.replace(/\([^()]*\)/g, ' ');
    s = s.replace(/\s*,\s*/g, ' / ').replace(/\s+/g, ' ').trim();
    /* "NVIDIA / NVIDIA GeForce ..." 这种重复的厂商名只留一个 (Keep only one copy of repeated vendor names such as "NVIDIA / NVIDIA GeForce ...") */
    var parts = s.split(' / ');
    if (parts.length > 1 && parts[1].toLowerCase().indexOf(parts[0].toLowerCase()) === 0) parts.shift();
    s = parts.join(' / ').replace(/\s*Direct3D1[01][^,]*$/i, '').replace(/\s*vs_5_0.*$/i, '').trim();
    if (s.length > 42) s = s.slice(0, 40) + '…';
    return s || '未知显卡';
  }

  function oneLine(info) {
    info = info || probe();
    var t = tierOf(info.tier);
    var bk = backendOf(info.gpu);
    var back = BACK_LABEL[bk];
    var nm = shortName(info.gpu);
    var head = (bk === 'software' || nm.indexOf(back) >= 0) ? nm : nm + ' · ' + back;
    return t.label + ' · ' + head + ' · ' +
      (info.webgl2 ? 'WebGL2' : 'WebGL1') + (info.maxTex ? ' · 纹理 ' + info.maxTex : '');
  }

  NS.GLTier = {
    TIERS: TIERS,
    probe: probe,
    tierOf: tierOf,
    oneLine: oneLine,
    backendOf: backendOf,
    shortName: shortName,
    judge: judge,
  };
})(typeof window !== 'undefined' ? window : this);