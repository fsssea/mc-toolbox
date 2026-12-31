/* ===================================================================
 * render-backend.js —— 3D 渲染后端（强制 OpenGL / 强制 Vulkan）（* render-backend.js -- 3D rendering backend (force OpenGL / force Vulkan)）
 * -------------------------------------------------------------------
 * 一句话：开发者选项里那两个开关的"总闸"，安卓和桌面各走各的路。（* In one line: the master switch behind the two developer options, with separate paths for Android and desktop.）
 *
 *   安卓：WebView 里的 WebGL 后端是系统定的，网页改不了。所以这里的（* Android: the WebGL backend inside the WebView is decided by the system and cannot be changed from the page. So）
 *        「强制」= 让 3D 预览丢掉 WebGL，直接走原生渲染器：（* "force" here means letting the 3D preview drop WebGL and go straight to native rendering:）
 *          gles   → 原生 EGL + OpenGL ES 3.0（GlNative，SurfaceView 上屏）（* gles   -> native EGL + OpenGL ES 3.0 (GlNative, drawn on a SurfaceView)）
 *          vulkan → 原生 Vulkan 交换链（libmctbvk 的渲染管线，走不通自动回 gles）（* vulkan -> native Vulkan swapchain (the libmctbvk pipeline, falling back to gles when it cannot run)）
 *   桌面：Electron 的后端能在启动参数里定，所以这里写配置文件 + 重启：（* Desktop: Electron's backend can be set through launch arguments, so a config file plus restart is used here:）
 *          gl     → --use-angle=gl
 *          vulkan → --use-angle=vulkan
 *
 * 存哪儿：（* Where it is stored:）
 *   安卓 localStorage 'mct3d.backend'（auto/gles/vulkan）（* Android localStorage 'mct3d.backend' (auto/gles/vulkan)）
 *   桌面 用户数据目录/render-backend.json（auto/gl/vulkan），由主进程读写（* Desktop <userData>/render-backend.json (auto/gl/vulkan), read and written by the main process）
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

  /* 安卓：问原生拿"现在到底是谁在画" (Android: ask native "who is actually drawing right now") */
  function androidStatus() {
    var out = { native: false, vulkan: '', vkDevice: '', renderer: '', gles: '' };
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
    out.gles = glesPath();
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
      if (!window.McExt) return false;
      var E = window.McExt;
      /* ExtBridge 里公开的是 vkAvailable；老包可能叫 vkRenderAvailable，两个都认 */
      var f = (typeof E.vkAvailable === 'function') ? E.vkAvailable
            : ((typeof E.vkRenderAvailable === 'function') ? E.vkRenderAvailable : null);
      if (!f) return false;
      return String(f.call(E)) === '1';
    } catch (e) { return false; }
  }

  /* 原生 GLES 现在画在哪儿：so = libmctbvk.so 里的 glrender.c；java = 退回 dex 里的 GlNative */
  function glesPath() {
    try {
      if (!window.McExt || typeof window.McExt.glBackend !== 'function') return 'java';
      var j = JSON.parse(String(window.McExt.glBackend()) || '{}');
      return j.backend === 'so' ? 'so' : 'java';
    } catch (e) { return 'java'; }
  }

  /* 给 UI 用：一份能直接显示的状态 (For the UI: a state that can be displayed directly) */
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
        actual: a.native ? (a.backendNow === 'vulkan' ? 'Vulkan'
                 : ('OpenGL ES' + (a.gles === 'so' ? '（.so 里的原生实现）' : '（dex 里的 Java 实现）')))
                : 'WebGL（网页渲染）',
        glesPath: a.gles,
        vulkan: a.vulkan, vkDevice: a.vkDevice, vkApi: a.vkApi,
        fps: a.fps || 0, verts: a.verts || 0, err: a.err || '',
        vkReady: isVkReady(),
        needRestart: false,
      });
    }
    return Promise.resolve({ platform: 'web', stored: stored, actual: 'WebGL（浏览器决定）', needRestart: false });
  }

  /* 主进程拿不到 glRenderer 时（有些启动方式 auxAttributes 是空的）， (When the main process cannot get glRenderer (auxAttributes is empty under some launch paths),)
     直接在页面里开一个 WebGL 上下文读 unmasked 串 —— 这个一定准（open a WebGL context in the page and read the unmasked string -- that is always accurate） */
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

  /* 桌面上"实际后端"看 ANGLE 报的名字：ANGLE (NVIDIA, Vulkan 1.3.x ...) (on desktop the "actual backend" comes from ANGLE's reported name: ANGLE (NVIDIA, Vulkan 1.3.x ...)) */
  function actualFromGpu(j) {
    var r = String((j && j.glRenderer) || '');
    if (!r) return '未知';
    if (/vulkan/i.test(r)) return 'Vulkan';
    if (/opengl|egl/i.test(r)) return 'OpenGL';
    if (/d3d|direct3d/i.test(r)) return 'Direct3D';
    return r.slice(0, 40);
  }

  /* 设后端。安卓立刻生效（下次进 3D 就换），桌面要重启 (Set the backend. Android applies it immediately (next 3D entry), desktop needs a restart) */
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

  /* 桌面才有：重启应用让内核参数生效 (Desktop only: restart the app so the kernel arguments take effect) */
  function restart() {
    if (window.McDesktop && typeof window.McDesktop.restartApp === 'function') {
      return window.McDesktop.restartApp();
    }
    location.reload();
    return Promise.resolve('reload');
  }

  /* ------------------------------------------------------------------
   * native() —— 给 3D 预览用的「原生桥」。（* native() -- the "native bridge" used by the 3D preview.）
   * 返回的对象形状跟 window.McExt 完全一样（glVersion/glAttach/glMeshChunk…），（* The returned object has exactly the window.McExt shape (glVersion/glAttach/glMeshChunk...),）
   * 所以区块查看器里那套调用一行都不用改：（* so the call sites in the chunk viewer need no changes at all:）
   *   跟随系统 / 强制 OpenGL ES → 原样返回 McExt（走 GlNative，EGL+GLES3）（* Follow system / force OpenGL ES -> return McExt as-is (GlNative, EGL+GLES3)）
   *   强制 Vulkan            → 返回代理，glXxx 自动转成 vkXxx（走 VkNative + libmctbvk.so）（* Force Vulkan            -> return a proxy that maps glXxx to vkXxx (VkNative + libmctbvk.so)）
   * 拿不到原生桥（桌面/网页/so 没加载）就返回 null，调用方自己回落 WebGL。（* When the native bridge is unavailable (desktop / web / .so not loaded) it returns null and the caller falls back to WebGL.）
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
    /* 自检：Vulkan 这边只探 instance/device（真上屏的交换链要等窗口建好才知道）， (Self-check: the Vulkan side only probes instance/device (the real swapchain is only known once the window exists),)
       形状跟 GlNative.selfTest 的 JSON 对齐，好让区块查看器复用同一段提示（the shape matches GlNative.selfTest's JSON so the chunk viewer can reuse the same hint） */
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

  /* * 当前该用哪个原生桥；没有就 null (* Which native bridge to use now; null when there is none) */
  function nativeBridge() {
    if (platform() !== 'android') return null;
    var E = window.McExt;
    if (!E || typeof E.glVersion !== 'function') return null;
    var want = localGet();
    if (want === 'gles') {
      /* 强制 OpenGL ES：方法还是那一套 glXxx，但 ExtBridge 会挑 .so 里的 glrender.c 先跑；
         万一 .so 起不来才退 dex 里的 GlNative，这时候明说一句，别让人以为开关是假的 */
      var path = glesPath();
      try { window.__mct3dGles = path; } catch (e) { }
      if (path !== 'so' && !window.__mct3dGlesWarned) {
        window.__mct3dGlesWarned = true;
        try {
          if (window.toast) toast('原生 GLES 在 .so 里没跑起来，已退回 dex 里的 Java 版');
        } catch (e) { }
      }
      return E;
    }
    if (want !== 'vulkan') return E;
    var hasVk = typeof E.vkVersion === 'function';
    var soOk = true;
    try { soOk = !(typeof E.vkAvailable === 'function') || String(E.vkAvailable()) === '1'; } catch (e) { soOk = false; }
    if (!hasVk || !soOk) {
      /* 想要 Vulkan 但这台机器给不了：明说，然后退回 GLES，不硬崩 (Vulkan wanted but unavailable on this machine: say so and fall back to GLES instead of crashing) */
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

  /* 桌面：启动后 8 秒自报一次平安（WebGL 能建就跑），主进程据此确认这次强制没翻车。 (Desktop: report once 8 seconds after startup (WebGL could be created if it runs), and the main process uses that to confirm the forced backend did not break)
     建不起来就不报 —— 下次启动自动退回跟随系统。（nothing is reported when it cannot be created, and the next start falls back to following the system automatically.） */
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
    /* 只在 8 秒后报一次太晚了：升级完重启，用户可能几秒内就把窗口关掉， (Reporting only after 8 seconds is too late: after an upgrade restart the user may close the window within seconds,)
       确认信号没发出去，主进程下次启动就误判成「强制后端把画面搞挂了」把开关关掉。（without that confirmation the main process decided on the next start that the forced backend had broken rendering and switched it off.）
       现在页面一能建 WebGL 就先报一次，8 秒再兜一次。（Now the page reports as soon as WebGL can be created and once more after 8 seconds.） */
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
    glesPath: glesPath,
    backendOf: function () {
      if (platform() !== 'android') return 'web';
      return localGet() === 'vulkan' ? 'vulkan' : 'gles';
    }
  };
})();