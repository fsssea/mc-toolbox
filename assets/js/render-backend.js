/* ===================================================================
 * render-backend.js —— 3D 渲染后端（强制 OpenGL / 强制 Vulkan）
 * -------------------------------------------------------------------
 * 一句话：开发者选项里那两个开关的"总闸"，安卓和桌面各走各的路。
 *
 *   安卓：WebView 里的 WebGL 后端是系统定的，网页改不了。所以这里的
 *        「强制」= 让 3D 预览丢掉 WebGL，直接走原生渲染器：
 *          gles   → 原生 EGL + OpenGL ES 3.0（GlNative，SurfaceView 上屏）
 *          vulkan → 原生 Vulkan 交换链（libmctbvk 的渲染管线，走不通自动回 gles）
 *   桌面：Electron 的后端能在启动参数里定，所以这里写配置文件 + 重启：
 *          gl     → --use-angle=gl
 *          vulkan → --use-angle=vulkan
 *
 * 存哪儿：
 *   安卓 localStorage 'mct3d.backend'（auto/gles/vulkan）
 *   桌面 用户数据目录/render-backend.json（auto/gl/vulkan），由主进程读写
 * =================================================================== */
(function () {
  'use strict';
  if (window.MCT3D) return;

  var KEY = 'mct3d.backend';

  function platform() {
    if (window.McExt && typeof window.McExt.glVersion === 'function') return 'android';
    if (window.McDesktop && typeof window.McDesktop.gpuInfo === 'function') return 'desktop';
    return 'web';
  }

  function localGet() {
    try {
      var v = String(localStorage.getItem(KEY) || 'auto');
      return (v === 'gles' || v === 'vulkan' || v === 'gl') ? v : 'auto';
    } catch (e) { return 'auto'; }
  }
  function localSet(v) {
    try { localStorage.setItem(KEY, v); return true; } catch (e) { return false; }
  }

  /* 安卓：问原生拿"现在到底是谁在画" */
  function androidStatus() {
    var out = { native: false, vulkan: '', vkDevice: '', renderer: '' };
    try {
      if (window.McExt && typeof window.McExt.glStatus === 'function') {
        var j = JSON.parse(String(window.McExt.glStatus()) || '{}');
        out.native = !!j.running;
        out.verts = j.verts | 0;
        out.fps = j.fps | 0;
        out.err = j.err || '';
        out.backendNow = j.backend || 'gles';
      }
    } catch (e) { }
    try {
      if (window.McExt && typeof window.McExt.glVkProbe === 'function') {
        var k = JSON.parse(String(window.McExt.glVkProbe()) || '{}');
        out.vulkan = k.ok ? '支持' : (k.why || k.stage || '不支持');
        out.vkDevice = k.device || '';
        out.vkApi = k.api || '';
        out.vkDeviceCreated = !!k.deviceCreated;
      }
    } catch (e) { }
    return out;
  }

  function isVkReady() {
    try {
      if (!window.McExt || typeof window.McExt.vkRenderAvailable !== 'function') return false;
      return String(window.McExt.vkRenderAvailable()) === '1';
    } catch (e) { return false; }
  }

  /* 给 UI 用：一份能直接显示的状态 */
  function describe() {
    var p = platform();
    var stored = localGet();
    if (p === 'desktop') {
      return Promise.resolve(window.McDesktop.renderBackend()).then(function (raw) {
        var j = {};
        try { j = JSON.parse(String(raw)); } catch (e) { j = {}; }
        var fb = j.fallback || null;
        return {
          platform: p,
          stored: j.disk || j.backend || 'auto',
          actual: fb ? ('已退回默认（强制 ' + (fb.from === 'vulkan' ? 'Vulkan' : 'OpenGL') + ' 没起来）')
            : ((function () {
              var bk = (j && j.disk && j.disk.backend) || (j && j.backend) || 'auto';
              var a = actualFromGpu(j) !== '未知' ? actualFromGpu(j) : actualFromWebgl();
              return bk === 'auto' ? ('跟随系统 · ' + a) : a;
            })()),
          needRestart: false,
          fellBack: fb,
          useGl: j.useGl || '', useAngle: j.useAngle || '',
          gpu: j.gpuStatus || {},
          canVulkan: !!j.canVulkan,
        };
      }).catch(function (e) {
        return { platform: p, stored: stored, actual: '未知', error: String(e) };
      });
    }
    if (p === 'android') {
      var a = androidStatus();
      return Promise.resolve({
        platform: p, stored: stored,
        actual: a.native ? (a.backendNow === 'vulkan' ? 'Vulkan' : 'OpenGL ES') : 'WebGL（网页渲染）',
        vulkan: a.vulkan, vkDevice: a.vkDevice, vkApi: a.vkApi,
        fps: a.fps || 0, verts: a.verts || 0, err: a.err || '',
        vkReady: isVkReady(),
        needRestart: false,
      });
    }
    return Promise.resolve({ platform: 'web', stored: stored, actual: 'WebGL（浏览器决定）', needRestart: false });
  }

  /* 主进程拿不到 glRenderer 时（有些启动方式 auxAttributes 是空的），
     直接在页面里开一个 WebGL 上下文读 unmasked 串 —— 这个一定准 */
  function actualFromWebgl() {
    try {
      var cv = document.createElement('canvas');
      var g = cv.getContext('webgl2') || cv.getContext('webgl');
      if (!g) return 'WebGL 起不来';
      var d = g.getExtension('WEBGL_debug_renderer_info');
      var r = d ? String(g.getParameter(d.UNMASKED_RENDERER_WEBGL))
                : String(g.getParameter(0x1F01));
      if (/vulkan/i.test(r)) return 'Vulkan';
      if (/opengl|egl/i.test(r)) return 'OpenGL';
      if (/d3d|direct3d/i.test(r)) return 'Direct3D';
      if (/swiftshader|software/i.test(r)) return '软件渲染';
      return r.slice(0, 28);
    } catch (e) { return '测不到'; }
  }

  /* 桌面上"实际后端"看 ANGLE 报的名字：ANGLE (NVIDIA, Vulkan 1.3.x ...) */
  function actualFromGpu(j) {
    var r = String((j && j.glRenderer) || '');
    if (!r) return '未知';
    if (/vulkan/i.test(r)) return 'Vulkan';
    if (/opengl|egl/i.test(r)) return 'OpenGL';
    if (/d3d|direct3d/i.test(r)) return 'Direct3D';
    return r.slice(0, 40);
  }

  /* 设后端。安卓立刻生效（下次进 3D 就换），桌面要重启 */
  function set(v) {
    var p = platform();
    if (p === 'desktop') {
      return window.McDesktop.setRenderBackend(v).then(function (raw) {
        var j = {};
        try { j = JSON.parse(String(raw)); } catch (e) { }
        return { ok: !!j.ok, backend: j.backend, needRestart: j.needRestart !== false, platform: p };
      });
    }
    if (v === 'gles' || v === 'vulkan' || v === 'auto') {
      return Promise.resolve({ ok: localSet(v), backend: v, needRestart: false, platform: p });
    }
    return Promise.resolve({ ok: false, backend: localGet(), needRestart: false, platform: p });
  }

  /* 桌面才有：重启应用让内核参数生效 */
  function restart() {
    if (window.McDesktop && typeof window.McDesktop.restartApp === 'function') {
      return window.McDesktop.restartApp();
    }
    location.reload();
    return Promise.resolve('reload');
  }

  /* ------------------------------------------------------------------
   * native() —— 给 3D 预览用的「原生桥」。
   * 返回的对象形状跟 window.McExt 完全一样（glVersion/glAttach/glMeshChunk…），
   * 所以区块查看器里那套调用一行都不用改：
   *   跟随系统 / 强制 OpenGL ES → 原样返回 McExt（走 GlNative，EGL+GLES3）
   *   强制 Vulkan            → 返回代理，glXxx 自动转成 vkXxx（走 VkNative + libmctbvk.so）
   * 拿不到原生桥（桌面/网页/so 没加载）就返回 null，调用方自己回落 WebGL。
   * ------------------------------------------------------------------ */
  var MAP = {
    glVersion: 'vkVersion',
    glAttach: 'vkAttach',
    glDetach: 'vkDetach',
    glMeshBegin: 'vkMeshBegin',
    glMeshChunk: 'vkMeshChunk',
    glMeshCommit: 'vkMeshCommit',
    glVolume: 'vkVolume',
    glAtlas: 'vkAtlas',
    glCamera: 'vkCamera',
    glStatus: 'vkStatus',
    glVkProbe: 'vkProbe'
  };

  function makeVkProxy(E) {
    var o = {};
    Object.keys(MAP).forEach(function (k) {
      var to = MAP[k];
      o[k] = (typeof E[to] === 'function')
        ? function () { return E[to].apply(E, arguments); }
        : function () { return '!这一端没有 ' + to; };
    });
    /* 自检：Vulkan 这边只探 instance/device（真上屏的交换链要等窗口建好才知道），
       形状跟 GlNative.selfTest 的 JSON 对齐，好让区块查看器复用同一段提示 */
    o.glSelfTest = function () {
      var j = {};
      try { j = JSON.parse(String(E.vkProbe())); } catch (e) { j = { ok: false, err: String(e) }; }
      if (j && j.ok) {
        return JSON.stringify({
          ok: true, renderer: j.device, depth: '?', mts: 0,
          vulkan: '真管线（' + j.api + '）', ms: 0, steps: []
        });
      }
      return JSON.stringify({
        ok: false, error: (j.stage ? ('Vulkan ' + j.stage + ' 阶段：') : '') + (j.err || j.why || '设备开不出来'),
        steps: []
      });
    };
    o.glVulkan = function () {
      try {
        var j = JSON.parse(String(E.vkProbe()));
        return j && j.ok ? ('支持 ' + j.device) : '不支持';
      } catch (e) { return '查不到'; }
    };
    o.__backend = 'vulkan';
    return o;
  }

  /** 当前该用哪个原生桥；没有就 null */
  function nativeBridge() {
    if (platform() !== 'android') return null;
    var E = window.McExt;
    if (!E || typeof E.glVersion !== 'function') return null;
    var want = localGet();
    if (want !== 'vulkan') return E;
    var hasVk = typeof E.vkVersion === 'function';
    var soOk = true;
    try { soOk = !(typeof E.vkAvailable === 'function') || String(E.vkAvailable()) === '1'; } catch (e) { soOk = false; }
    if (!hasVk || !soOk) {
      /* 想要 Vulkan 但这台机器给不了：明说，然后退回 GLES，不硬崩 */
      if (!window.__mct3dVkMissing) {
        window.__mct3dVkMissing = true;
        try {
          if (window.toast) toast('这台机器给不了 Vulkan 原生渲染，已用 OpenGL ES');
        } catch (e) { }
      }
      return E;
    }
    return makeVkProxy(E);
  }

  /* 桌面：启动后 8 秒自报一次平安（WebGL 能建就跑），主进程据此确认这次强制没翻车。
     建不起来就不报 —— 下次启动自动退回跟随系统。 */
  function confirmAlive() {
    if (platform() !== 'desktop') return;
    var fired = false;
    function once(why) {
      if (fired) return;
      var can = false;
      try {
        var cv = document.createElement('canvas');
        can = !!(cv.getContext('webgl2') || cv.getContext('webgl'));
      } catch (e) { can = false; }
      if (!can) { try { console.warn('[3D后端] WebGL 建不起来，这次不确认'); } catch (e) { } return; }
      fired = true;
      try {
        if (window.McDesktop && window.McDesktop.renderBackendOk) window.McDesktop.renderBackendOk();
      } catch (e) { }
    }
    /* 只在 8 秒后报一次太晚了：升级完重启，用户可能几秒内就把窗口关掉，
       确认信号没发出去，主进程下次启动就误判成「强制后端把画面搞挂了」把开关关掉。
       现在页面一能建 WebGL 就先报一次，8 秒再兜一次。 */
    function early() { setTimeout(function () { once('early'); }, 300); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', early);
    else early();
    setTimeout(function () { once('late'); }, 8000);
  }
  try { confirmAlive(); } catch (e) { }

  window.MCT3D = {
    KEY: KEY,
    platform: platform,
    get: localGet,
    set: set,
    describe: describe,
    restart: restart,
    androidStatus: androidStatus,
    native: nativeBridge,
    backendOf: function () {
      if (platform() !== 'android') return 'web';
      return localGet() === 'vulkan' ? 'vulkan' : 'gles';
    }
  };
})();