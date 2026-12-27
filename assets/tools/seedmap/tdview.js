/* ===================================================================
 * tdview.js —— 种子查询器的 3D 视图（区块级） （* tdview.js -- the seed viewer's 3D view (chunk level)）
 *
 * 和区块查看器共用一套渲染器（chunkedit/preview3d.js），区别只有两点：（* Shares one renderer with the chunk viewer (chunkedit/preview3d.js); only two things differ:）
 *   1. 区块查看器一次只喂一个区块（16×16）；这里一次喂 2×2 区块（32×32），（* 1. The chunk viewer feeds one chunk (16x16) at a time; this feeds 2x2 chunks (32x32),)
 *      屏幕最多摆四个区块，再多网格量翻倍、手机也看不全。（* so at most four chunks are on screen; more doubles the mesh count and a phone cannot see it all anyway.）
 *   2. 区块查看器的数据来自存档；这里的数据来自种子查询器的高度 + 群系，（* 2. The chunk viewer's data comes from a save; this data comes from the seed viewer's height + biome,)
 *      由 seedvoxel.js 补成方块。（* inflated into blocks by seedvoxel.js.）
 *
 * 平移不是「挪镜头」而是「挪窗口」：（* Panning does not move the camera but the window:）
 *   窗口按区块对齐，双指拖到边上一格就整块换掉、重新建网格，（* the window is chunk-aligned, and dragging one chunk past the edge swaps that chunk and rebuilds the mesh,)
 *   这样任何时刻画布里的体素都是四个区块，不会随着拖动越堆越多。（* so at any moment the canvas holds voxels for exactly four chunks and never piles up while dragging.）
 * =================================================================== */
(function (global) {
  'use strict';

  var SV = global.SeedVoxel;
  var NS = global.MCBE = global.MCBE || {};

  var FOV = 0.72;                 /* 和渲染器里的 perspective(0.72, ...) 对齐 (Aligned with perspective(0.72, ...) in the renderer) */

  var S = {
    ready: false,
    glCanvas: null, ovCanvas: null, octx: null,
    view: null, cssW: 320, cssH: 320, dpr: 1,
    ctx: null, list: [],
    cx0: 0, cz0: 0, ox: 0, oz: 0,
    yaw: -0.66, pitch: 0.50, zoom: 1,
    cut: 0, vol: null,
    /* 窗口大小（区块数）：2×2 看细节，4×4 / 8×8 看整片 (Window size in chunks: 2x2 for detail, 4x4 / 8x8 for the whole area) */
    winNx: 2, winNz: 2, tops: null,
    arrows: [],         /* 屏幕边缘的结构箭头，点选要用 (Structure arrows at the screen edge, used for picking) */
    faces: 0, glMs: 0,
    /* 光影与时间：和区块查看器同一套引擎、同一份预设，只是时间轴换成游戏刻 (Lighting and time: same engine and presets as the chunk viewer, only the time axis is in game ticks) */
    preset: 'vv', ticks: 6000, engineOn: false,
  };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ---------- 时间：游戏刻 ---------- (---------- time: game ticks ----------)
   * 刻 0 = 早上 6:00 日出、6000 = 正午、12000 = 18:00 日落、18000 = 午夜，跟游戏里 /time 那套一致 (Tick 0 = 06:00 sunrise, 6000 = noon, 12000 = 18:00 sunset, 18000 = midnight, matching the in-game /time scale) */
  function clockOf(t) {
    t = ((Math.round(+t || 0) % 24000) + 24000) % 24000;
    var h = t / 1000 + 6;
    if (h >= 24) h -= 24;
    var hh = Math.floor(h), mm = Math.round((h - hh) * 60);
    if (mm >= 60) { mm -= 60; hh = (hh + 1) % 24; }
    return {
      tick: t, hour: h, hh: hh, mm: mm,
      text: (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm,
      day: Math.floor(((Math.round(+t || 0) % 240000) + 240000) % 240000 / 24000) + 1,
      night: (t < 13000 || t > 23000) ? false : true,
    };
  }

  /* 按当前预设 + 游戏刻起（或关掉）灵迹引擎。下界/末地没有天空光，保持原样不开 (Start (or stop) the LumenTrail engine for the current preset and tick. The Nether and the End have no sky light, so they stay off) */
  function applyEngine() {
    if (!S.ready) return;
    var st = S.view.state;
    var dim = S.ctx ? S.ctx.dim : 'overworld';
    if (dim !== 'overworld' || S.preset === 'off') {
      st.engine = null;
      st.brightness = (dim === 'overworld') ? 0.8 : 1.0;
      S.engineOn = false;
      return;
    }
    var c = clockOf(S.ticks);
    var tbl = S.view.fxPresets || {};
    var src = tbl[S.preset] || {};
    var p = {};
    for (var k in src) {
      if (k === 'label' || k === 'shadowSize') continue;
      p[k] = src[k];
    }
    p.on = true;
    p.preset = S.preset;
    p.time = c.hour;          /* 老字段：引擎和 Java 那边都认小时 (Old field: the engine and the Java side both read hours) */
    p.ticks = c.tick;         /* 新字段：真按游戏刻摆太阳和月亮 (New field: put the sun and moon by game tick) */
    /* 种子页是给人看地形的工具，夜里纯按真实来会黑到看不清，环境光给个下限 (This page is a tool for looking at terrain; pure realism would go too dark at night, so keep a minimum ambient) */
    p.ambient = Math.max(p.ambient != null ? p.ambient : 0.6, 0.80);
    /* 天体（太阳圆盘 / 月亮 + 月相）只有种子页开，区块查看器还是原来的样子 (Celestial bodies (sun disc, moon and phase) are only drawn on the seed page; the chunk viewer keeps its old look) */
    p.disk = S.preset === 'rt' ? 2 : 1;
    p.shadowQ = S.preset === 'rt' ? 2 : 1;
    p.res = 0.9;
    p.bloom = S.preset === 'rt' ? 26 : 22;
    /* 种子页就一块 32×32 的地，光比区块查看器小，曝光压低一点，免得黄昏整片泛白 (The seed page shows one 32x32 patch, so the light range is smaller than in the chunk viewer; lower exposure a little so dusk does not wash out) */
    p.exposure = S.preset === 'rt' ? 1.0 : 0.98;
    /* 天色整体压一档：不放的话黄昏那圈亮到发白，太阳反而看不见 (Dim the sky overall; otherwise the dusk band is so bright that the sun itself disappears) */
    p.skyDim = S.preset === 'rt' ? 0.62 : 0.70;
    st.engine = p;
    st.brightness = 1.0;
    S.engineOn = true;
  }

  /* ---------- 初始化 ---------- (---------- init ----------) */
  function init(glCanvas, ovCanvas) {
    if (S.ready) return true;
    if (!SV || !NS.Preview3D) return false;
    var view;
    try { view = NS.Preview3D.create(glCanvas); } catch (e) { return false; }
    S.view = view;
    S.glCanvas = glCanvas;
    S.ovCanvas = ovCanvas;
    S.octx = ovCanvas.getContext('2d');
    view.state.engine = null;      /* 先关着，等 S.ctx 有维度以后再按预设决定 (Kept off for now; decided from the preset once S.ctx has a dimension) */
    view.state.brightness = 0.72;
    try { view.setPalette(SV.palette()); } catch (e) {}
    S.ready = true;
    return true;
  }

  /* 把世界坐标落到「窗口中心」：窗口是 N×N 块，就把这个点摆到整片的正中偏一点点，
     免得每次都正好压在区块边界上（那样四块名字会叠在一起） (Snap a world point to the window centre: with an NxN window put the point just off the middle of the whole patch so it never lands exactly on a chunk border)
     返回窗口左上角的区块号和窗口中心到窗口几何中心的偏移（±8 以内） */
  function snapCenter(cx, cz) {
    var nx = S.winNx, nz = S.winNz;
    var cx0 = Math.floor(cx / 16) - Math.floor((nx - 1) / 2);
    var cz0 = Math.floor(cz / 16) - Math.floor((nz - 1) / 2);
    var ox = cx - (cx0 * 16 + nx * 8);
    var oz = cz - (cz0 * 16 + nz * 8);
    while (ox > 8) { cx0++; ox -= 16; }
    while (ox < -8) { cx0--; ox += 16; }
    while (oz > 8) { cz0++; oz -= 16; }
    while (oz < -8) { cz0--; oz += 16; }
    return { cx0: cx0, cz0: cz0, ox: ox, oz: oz };
  }

  /* ---------- 配置：换种子 / 维度 / 版本 / 中心 ---------- (---------- configure: seed / dimension / version / centre ----------) */
  function configure(opt) {
    if (!S.ready) return false;
    S.ctx = {
      seed: opt.seed, seedKey: opt.seedKey, version: opt.version, dim: opt.dim,
      cx: opt.cx | 0, cz: opt.cz | 0,
    };
    S.list = (opt.list || []).slice(0, 40);
    /* 窗口跟着查询中心走，但把中心摆在窗口中间偏一点点，免得每次都在边界上 (The window follows the query centre but keeps it just off the middle so it never lands exactly on a border) */
    var c0 = snapCenter(opt.cx | 0, opt.cz | 0);
    S.cx0 = c0.cx0; S.cz0 = c0.cz0; S.ox = c0.ox; S.oz = c0.oz;
    applyEngine();
    S.zoom = 1; S.yaw = -0.66; S.pitch = 0.50;
    rebuild();
    draw();
    return true;
  }

  function applyCam() {
    if (!S.vol || !S.view) return;
    var st = S.view.state;
    var vol = S.vol;
    st.yaw = S.yaw;
    st.pitch = S.pitch;
    var ty = vol.surface - vol.yMin;
    /* 剖切时视线压到剖面正中，普通视角略低于地表，让岩体也留点余量 (In section mode aim at the middle of the cut face; in normal mode sit just below the surface so some rock stays in frame) */
    var aim = S.cut > 0 ? (clamp(S.cut - vol.yMin, 0, vol.h) + ty) / 2 : ty - 6;
    st.target = [vol.w / 2 + S.ox, clamp(aim, 2, vol.h - 2), vol.d / 2 + S.oz];
    /* 自动取景：算出「刚好把 32×32 地面塞进画布」要退多远，再除以缩放 (Auto framing: work out how far back it takes to fit the 32x32 ground into the canvas, then divide by the zoom)
       写死距离在竖屏 / 横屏 / 平板上都会偏，所以按当前画布比例现算 (A hard-coded distance drifts between portrait, landscape and tablets, so it is computed from the current canvas ratio here) */
    st.dist = clamp(fitDist(vol, st.target) / S.zoom, 22, 400);
  }

  /* 用同一套透视公式反推距离：从近往远试，直到地面四角都进画面 (Reverse the same projection to find the distance: try from near to far until the four ground corners are in frame) */
  function fitDist(vol, target) {
    var aspect = (S.cssW || 400) / Math.max(1, (S.cssH || 400));
    var th = Math.tan(FOV / 2);
    var yTop = clamp(vol.surface - vol.yMin - 4, 0, vol.h);
    var pts = [[0, yTop, 0], [vol.w, yTop, 0], [0, yTop, vol.d], [vol.w, yTop, vol.d]];
    /* 剖切时把整块（含底面）一起取景，剖面才是主角 (In section mode frame the whole slab including its bottom, so the cut face is the subject) */
    if (S.cut > 0) pts = pts.concat([[0, 0, 0], [vol.w, 0, 0], [0, 0, vol.d], [vol.w, 0, vol.d]]);
    var cp = Math.cos(S.pitch), sp = Math.sin(S.pitch);
    var dirX = cp * Math.sin(S.yaw), dirY = sp, dirZ = cp * Math.cos(S.yaw);
    var d = 34;
    for (var it = 0; it < 40; it++, d *= 1.1) {
      var eye = [target[0] + dirX * d, target[1] + dirY * d, target[2] + dirZ * d];
      var fx = target[0] - eye[0], fy = target[1] - eye[1], fz = target[2] - eye[2];
      var fl = Math.hypot(fx, fy, fz) || 1;
      fx /= fl; fy /= fl; fz /= fl;
      /* right = 视线 × 世界上方 (right = view direction cross world up) */
      var rx = fz, ry = 0, rz = -fx;
      var rl = Math.hypot(rx, ry, rz) || 1;
      rx /= rl; ry /= rl; rz /= rl;
      var ux2 = ry * fz - rz * fy, uy2 = rz * fx - rx * fz, uz2 = rx * fy - ry * fx;
      var ok = true;
      for (var i = 0; i < 4; i++) {
        var vx = pts[i][0] - eye[0], vy = pts[i][1] - eye[1], vz = pts[i][2] - eye[2];
        var z = vx * fx + vy * fy + vz * fz;
        if (z <= 0.5) { ok = false; break; }
        var nx = (vx * rx + vy * ry + vz * rz) / (z * th * aspect);
        var ny = (vx * ux2 + vy * uy2 + vz * uz2) / (z * th);
        if (Math.abs(nx) > 0.86 || Math.abs(ny) > 0.86) { ok = false; break; }
      }
      if (ok) return d;
    }
    return d;
  }

  /* 每一列的地表高度：区块分界线要贴着地面走，就得知道每一列顶在哪 (Ground height per column: the chunk borders follow the terrain, so each column's top is needed) */
  function columnTops(vol) {
    var w = vol.w, d = vol.d, h = vol.h, data = vol.data;
    var tops = new Int16Array(w * d);
    for (var z = 0; z < d; z++) {
      for (var x = 0; x < w; x++) {
        var t = vol.yMin;
        for (var y = h - 1; y >= 0; y--) {
          if (data[(y * d + z) * w + x]) { t = vol.yMin + y; break; }
        }
        tops[z * w + x] = t;
      }
    }
    return tops;
  }

  function rebuild() {
    if (!S.ready || !S.ctx) return;
    var t0 = performance.now();
    var vol = SV.build({
      seed: S.ctx.seed, seedKey: S.ctx.seedKey, version: S.ctx.version,
      dim: S.ctx.dim, chunkX: S.cx0, chunkZ: S.cz0, nx: S.winNx, nz: S.winNz,
      /* 窗口越大，地表高差越大：18 格厚只够两块区块，8×8 会削成一刀平的薄片
         (The bigger the window the larger the height spread: 18 blocks of depth only suits 2x2, and 8x8 would end up a flat wafer) */
      cut: S.cut, band: Math.max(18 + (S.winNx - 2) * 6, S.cut > 0 ? 42 : 0),
    });
    S.vol = vol;
    S.tops = columnTops(vol);
    S.view.setVolume(vol);
    var st = S.view.state;
    st.yMin = vol.yMin;
    st.yMax = S.cut > 0 ? Math.min(S.cut, vol.yMax) : vol.yMax;
    applyEngine();
    applyCam();
    S.view.rebuild();
    S.faces = st.faces || 0;
    S.buildMs = Math.round(performance.now() - t0);
    /* 新图块落进图集后，第一帧有时会先出一帧空白（贴图还没生效），这里补画一帧兜底 (After new tiles land in the atlas the first frame can come out blank before the texture takes effect, so draw one more frame here) */
    S.needsRedraw = 2;
  }

  /* ---------- 画 ---------- (---------- draw ----------) */
  function draw() {
    if (!S.ready || !S.vol) return;
    S.cssW = S.glCanvas.clientWidth || 320;
    S.cssH = S.glCanvas.clientHeight || 320;
    S.view.draw();
    if (S.needsRedraw > 0) { S.needsRedraw--; if (S.needsRedraw > 0) S.view.draw(); }
    S.glMs = Math.round(S.view.state.lastMs || 0);
    drawOverlay();
    /* 通知外部刷新底栏文案（平移换块后区块号会变） (Tell the outside world to refresh the bottom bar text (chunk numbers change after a pan)) */
    if (S.onDraw) { try { S.onDraw(); } catch (e) {} }
  }

  function project(x, y, z) {
    var m = S.view && S.view.state && S.view.state.mvp;
    if (!m) return null;
    var cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    var cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    var cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0.001) return null;
    var nx = cx / cw, ny = cy / cw;
    return {
      x: (nx * 0.5 + 0.5) * S.cssW,
      y: (0.5 - ny * 0.5) * S.cssH,
      nx: nx, ny: ny, w: cw,
      inside: Math.abs(nx) < 0.94 && Math.abs(ny) < 0.88,
    };
  }

  function pill(g, x, y, text, color) {
    g.font = '10px system-ui, -apple-system, "PingFang SC", sans-serif';
    var tw = g.measureText(text).width;
    var pad = 5, hh = 15;
    var bx = x - tw / 2 - pad, by = y - hh;
    g.fillStyle = 'rgba(8,12,18,.72)';
    g.strokeStyle = 'rgba(120,150,190,.30)';
    g.lineWidth = 1;
    var r = 4;
    g.beginPath();
    g.moveTo(bx + r, by);
    g.lineTo(bx + tw + pad * 2 - r, by);
    g.quadraticCurveTo(bx + tw + pad * 2, by, bx + tw + pad * 2, by + r);
    g.lineTo(bx + tw + pad * 2, by + hh - r);
    g.quadraticCurveTo(bx + tw + pad * 2, by + hh, bx + tw + pad * 2 - r, by + hh);
    g.lineTo(bx + r, by + hh);
    g.quadraticCurveTo(bx, by + hh, bx, by + hh - r);
    g.lineTo(bx, by + r);
    g.quadraticCurveTo(bx, by, bx + r, by);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = color || '#cfe0ff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, x, by + hh / 2 + 0.5);
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    /* 一根小钉子连到地面，标出这块区块在哪 (A small pin down to the ground so the chunk's position is clear) */
    g.strokeStyle = 'rgba(150,180,220,.35)';
    g.beginPath();
    g.moveTo(x, by + hh);
    g.lineTo(x, y + 6);
    g.stroke();
  }

  /* 区块分界线：每 16 格一条，贴着地表起伏画，一眼看出这片是几块拼的
     (Chunk borders: one line every 16 blocks, following the terrain so it is obvious how many chunks the patch is made of) */
  function drawChunkBorders(g, vol) {
    var tops = S.tops;
    if (!tops) return;
    var big = vol.nx * vol.nz > 16;
    var step = big ? 8 : 4;               /* 块越多取样越稀，线还是顺的 (Sample more sparsely with more chunks; the line still reads smooth) */
    var useCut = S.cut > 0;
    var cutVy = useCut ? clamp(S.cut - vol.yMin, 0, vol.h) : 0;
    g.save();
    g.lineWidth = 1.2;
    g.strokeStyle = big ? 'rgba(126,200,255,.42)' : 'rgba(126,200,255,.62)';
    g.setLineDash([5, 4]);

    function poly(fixed, axis) {
      var n = axis === 'x' ? vol.d : vol.w;   /* axis='x'：x 固定、沿 z 走 (axis 'x': x fixed, running along z) */
      var started = false;
      var ts = [];
      for (var t = 0; t < n; t += step) ts.push(t);
      if (!ts.length || ts[ts.length - 1] !== n - 1) ts.push(n - 1);
      for (var k = 0; k < ts.length; k++) {
        var i = ts[k];
        var x = axis === 'x' ? fixed : i;
        var z = axis === 'x' ? i : fixed;
        x = clamp(x, 0, vol.w - 1); z = clamp(z, 0, vol.d - 1);
        var wy = useCut ? vol.yMin + cutVy : tops[z * vol.w + x] + 0.7;
        var p = project(x, clamp(wy - vol.yMin, 0, vol.h), z);
        if (!p) { started = false; continue; }
        if (!started) { g.beginPath(); g.moveTo(p.x, p.y); started = true; }
        else g.lineTo(p.x, p.y);
      }
      if (started) g.stroke();
    }

    for (var kx = 0; kx <= vol.nx; kx++) poly(kx * 16, 'x');
    for (var kz = 0; kz <= vol.nz; kz++) poly(kz * 16, 'z');
    g.restore();
  }

  function drawOverlay() {
    var w = S.cssW, h = S.cssH;
    var dpr = Math.min(2, global.devicePixelRatio || 1);
    var ov = S.ovCanvas;
    var pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (ov.width !== pw || ov.height !== ph) { ov.width = pw; ov.height = ph; }
    var g = S.octx;
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    var vol = S.vol;
    if (!vol) return;

    /* 区块分界线先画，名字压在上面 (Chunk borders go down first, names on top) */
    drawChunkBorders(g, vol);

    /* 四块区块的名字钉在各自地面中心；窗口放大到一片以后就不逐个标了，会糊成一片
       (The chunk names pinned to each chunk's ground centre; once the window is a whole area they are skipped, as they would crowd together) */
    if (vol.nx * vol.nz <= 4) for (var cz = 0; cz < vol.nz; cz++) {
      for (var cx = 0; cx < vol.nx; cx++) {
        var top = vol.chunkTops[cz * vol.nx + cx];
        var yv = clamp(top, vol.yMin + 1, S.view.state.yMax) - vol.yMin + 1;
        /* 名字钉在四块各自的外角，四块再小也不会叠在一起 (Names go to each chunk's outer corner so the four never overlap, however small they are) */
        var px18 = cx * 16 + (cx ? 13 : 3);
        var pz18 = cz * 16 + (cz ? 13 : 3);
        var p = project(px18, yv, pz18);
        if (!p || !p.inside) continue;
        var label = (vol.chunkX + cx) + ', ' + (vol.chunkZ + cz);
        pill(g, clamp(p.x, 34, w - 34), p.y - 4, label, '#cfe0ff');
      }
    }

    /* 结构：四个区块里几乎不可能正好有结构，所以远处的画成屏幕边缘的箭头，点一下能进细看 (Structures: four chunks almost never contain one, so distant ones become edge arrows, and a tap opens the detail view) */
    S.arrows = [];
    if (S.list.length) {
      var s = Math.sin(S.yaw), c = Math.cos(S.yaw);
      var worldCx = vol.chunkX * 16 + vol.w / 2 + S.ox;
      var worldCz = vol.chunkZ * 16 + vol.d / 2 + S.oz;
      var shown = 0;
      for (var i = 0; i < S.list.length && shown < 5; i++) {
        var it = S.list[i];
        var wx = it.x - vol.chunkX * 16;
        var wz = it.z - vol.chunkZ * 16;
        var yw = clamp(vol.surface, vol.yMin + 1, S.view.state.yMax) - vol.yMin;
        var pr = project(wx, yw, wz);
        if (pr && pr.inside) {
          /* 正好落在窗口里：画个点 (Right inside the window: draw a dot) */
          g.beginPath();
          g.arc(pr.x, pr.y, 3, 0, 6.2832);
          g.fillStyle = it.color || '#8fd47a';
          g.fill();
          g.strokeStyle = 'rgba(0,0,0,.55)';
          g.lineWidth = 1;
          g.stroke();
          S.arrows.push({ x: pr.x, y: pr.y, i: i, r: 13 });
          shown++;
          continue;
        }
        /* 窗口外：算它在这个视角下偏屏幕哪一边 (Outside the window: work out which side of the screen it falls on at this angle) */
        var dx = it.x - worldCx, dz = it.z - worldCz;
        var rx = dx * c - dz * s;         /* 屏幕右 (Screen right) */
        var rz = dx * s + dz * c;         /* 屏幕里（越大越远） (Screen depth: larger is farther) */
        var ang = Math.atan2(-rz, rx);
        var rad = Math.min(w, h) * 0.42;
        var ax = clamp(w / 2 + Math.cos(ang) * rad, 22, w - 22);
        var ay = clamp(h / 2 + Math.sin(ang) * rad, 46, h - 30);
        g.save();
        g.translate(ax, ay);
        g.rotate(ang);
        g.beginPath();
        g.moveTo(8, 0); g.lineTo(-5, -5.5); g.lineTo(-5, 5.5);
        g.closePath();
        g.fillStyle = it.color || '#8fd47a';
        g.globalAlpha = 0.88;
        g.fill();
        g.restore();
        g.globalAlpha = 1;
        g.font = '9.5px system-ui, sans-serif';
        g.fillStyle = 'rgba(220,232,248,.86)';
        var txt = it.name + ' ' + Math.round(Math.hypot(it.x - worldCx, it.z - worldCz)) + '格';
        var tw = g.measureText(txt).width;
        g.textAlign = 'center';
        g.fillText(txt, clamp(ax, tw / 2 + 4, w - tw / 2 - 4), ay + (Math.sin(ang) > 0 ? 16 : -10));
        g.textAlign = 'left';
        S.arrows.push({ x: ax, y: ay, i: i, r: 16 });
        shown++;
      }
    }

    /* 左上角：当前窗口 (Top left: the current window) */
    g.font = '10px system-ui, sans-serif';
    g.fillStyle = 'rgba(200,214,232,.62)';
    g.fillText('窗口 区块 ' + vol.chunkX + '~' + (vol.chunkX + vol.nx - 1) + ' / ' + vol.chunkZ + '~' + (vol.chunkZ + vol.nz - 1) + ' · ' + (vol.nx * vol.nz) + ' 区块 · ' + (vol.w) + '×' + (vol.d) + ' 方块', 8, 14);

    /* 左下角：体素量 / 耗时，调性能时有用 (Bottom left: voxel count / timings, useful when tuning performance) */
    g.fillStyle = 'rgba(200,214,232,.45)';
    g.fillText('y ' + vol.yMin + '~' + S.view.state.yMax + (S.cut > 0 ? '（剖切）' : '') +
      ' · 体素 ' + fmtFaces(vol.solid) + ' · 面 ' + fmtFaces(S.faces) + ' · 网格 ' + S.glMs + ' ms', 8, 28);
  }

  function fmtFaces(n) {
    n = n | 0;
    if (n >= 10000) return (n / 10000).toFixed(1) + ' 万';
    return String(n);
  }

  /* ---------- 手势 ---------- (---------- gestures ----------) */
  function orbit(dx, dy) {
    S.yaw -= dx * 0.008;
    S.pitch = clamp(S.pitch + dy * 0.005, 0.06, 1.42);
    applyCam();
    draw();
  }

  /* 直接定朝向（俯仰角小 = 抬头看天），外部脚本和「看天」快捷键都用它 (Set the view angle directly: a small pitch means looking up at the sky; used by scripts and a look-up shortcut) */
  function look(yaw, pitch) {
    S.yaw = yaw;
    S.pitch = clamp(pitch, 0.02, 1.42);
    applyCam();
    draw();
  }

  function pan(dxPx, dyPx) {
    if (!S.vol) return;
    var st = S.view.state;
    /* 一个像素在地面上大概多长：按目标点的可视高度算 (Roughly how long one pixel is on the ground, from the visible height at the target) */
    var k = 2 * st.dist * Math.tan(FOV / 2) / Math.max(1, S.cssH);
    var s = Math.sin(S.yaw), c = Math.cos(S.yaw);
    var rightX = c, rightZ = -s;
    var fwdX = s, fwdZ = c;
    var dX = (-dxPx * rightX + dyPx * fwdX) * k;
    var dZ = (-dxPx * rightZ + dyPx * fwdZ) * k;
    S.ox += dX;
    S.oz += dZ;
    var moved = false;
    while (S.ox > 8) { S.cx0++; S.ox -= 16; moved = true; }
    while (S.ox < -8) { S.cx0--; S.ox += 16; moved = true; }
    while (S.oz > 8) { S.cz0++; S.oz -= 16; moved = true; }
    while (S.oz < -8) { S.cz0--; S.oz += 16; moved = true; }
    if (moved) rebuild(); else applyCam();
    draw();
  }

  function zoomBy(k) {
    S.zoom = clamp(S.zoom * k, 0.75, 3.2);
    applyCam();
    draw();
  }

  function setCut(y) {
    S.cut = y | 0;
    rebuild();
    draw();
  }

  function reset() {
    S.zoom = 1; S.yaw = -0.66; S.pitch = 0.50; S.ox = 0; S.oz = 0;
    if (S.ctx) {
      var c = snapCenter(S.ctx.cx | 0, S.ctx.cz | 0);
      S.cx0 = c.cx0; S.cz0 = c.cz0; S.ox = c.ox; S.oz = c.oz;
    }
    rebuild();
    draw();
  }

  /* 换窗口大小（区块数）：2×2 看细节，4×4 看一片，8×8 就是整存档一大片
     换的时候保持当前看的位置，不把人拽回查询中心 (Change the window size in chunks: 2x2 for detail, 4x4 for an area, 8x8 for a whole stretch; the current view centre is kept) */
  function setWindow(n) {
    n = clamp(Math.round(+n || 2), 2, 8);
    if (n === S.winNx && n === S.winNz) return false;
    var wcx = S.cx0 * 16 + S.winNx * 8 + S.ox;
    var wcz = S.cz0 * 16 + S.winNz * 8 + S.oz;
    S.winNx = n; S.winNz = n;
    var c = snapCenter(Math.round(wcx), Math.round(wcz));
    S.cx0 = c.cx0; S.cz0 = c.cz0; S.ox = c.ox; S.oz = c.oz;
    rebuild();
    draw();
    return true;
  }

  /* 把外部（种子页自己从官方仓库取的）图集交给渲染器；不打这个入口，3D 只有调色板色块
     (Hand an outside atlas (the seed page's own, fetched from the official repo) to the renderer; without this the 3D view only has palette colours) */
  function setAtlas(canvas, tiles) {
    if (!S.ready || !S.view || !canvas) return false;
    S.view.setAtlas(canvas, tiles);
    /* setAtlas 会清掉体素逼它重算，所以得把同一份体素再喂一遍 (setAtlas clears the volume to force a rebuild, so feed the same voxels in again) */
    if (S.vol) { S.view.setVolume(S.vol); applyCam(); S.view.rebuild(); S.faces = S.view.state.faces || S.faces; S.needsRedraw = 2; }
    draw();
    return true;
  }

  function hit(x, y) {
    for (var i = S.arrows.length - 1; i >= 0; i--) {
      var a = S.arrows[i];
      if (Math.hypot(a.x - x, a.y - y) <= a.r) return a.i;
    }
    return -1;
  }

  function info() {
    var v = S.vol;
    if (!v) return null;
    return {
      chunkX: v.chunkX, chunkZ: v.chunkZ, nx: v.nx, nz: v.nz,
      faces: S.faces, ms: S.glMs, buildMs: S.buildMs || 0,
      yMin: v.yMin, yMax: S.view.state.yMax, cut: S.cut,
      surface: v.surface, solid: v.solid, zoom: S.zoom,
    };
  }

  /* 把时间落到引擎上：读数、滑杆、引擎里的刻数一起改 (Apply a time to the engine: readout, slider and the engine tick all move together) */
  function applyTime(ticks) {
    var c = clockOf(ticks);
    S.ticks = c.tick;
    var eng = S.view && S.view.state.engine;
    if (eng) { eng.ticks = c.tick; eng.time = c.hour; }
    S.needsRedraw = 1;
    /* 通知界面同步滑杆和读数，别让「画面 18:00、标签还写 12:00」 (Tell the UI to sync slider and readout) */
    try {
      window.dispatchEvent(new CustomEvent('tdclock', { detail: { tick: c.tick } }));
    } catch (e) {}
    return c;
  }

  /* ---------- 时间流逝 ---------- */
  /* 按游戏速度往前走：1 秒 = 20 刻，一整天 24000 刻 = 20 分钟；到 24000 刻回到 0 重新循环
     (Advance at game speed: 20 ticks per second, a full 24000-tick day takes 20 minutes, then wrap back to 0) */
  var FLOW = { on: false, spd: 1, raf: 0, last: 0, acc: 0, drawAt: 0, tps: 20 };

  function flowStep(now) {
    FLOW.raf = 0;
    if (!FLOW.on) return;
    var dt = FLOW.last ? (now - FLOW.last) / 1000 : 0;
    FLOW.last = now;
    /* 一帧最多补 0.5 秒，切到别的标签页再回来别一下跳半天 (Catch up at most 0.5s per frame so returning to the tab does not jump half a day) */
    if (dt > 0.5) dt = 0.5;
    FLOW.acc += dt * FLOW.tps * FLOW.spd;
    /* 一秒画 25 帧就够了，太阳挪得再细肉眼也看不出来，省点电 (25 fps is plenty: finer steps are invisible and cost battery) */
    if (!FLOW.drawAt || now - FLOW.drawAt >= 40) {
      var step = Math.min(1200, Math.floor(FLOW.acc));
      FLOW.acc -= step;
      if (step > 0) {
        applyTime((S.ticks + step) % 24000);
        FLOW.drawAt = now;
        draw();
      }
    }
    FLOW.raf = requestAnimationFrame(flowStep);
  }

  function setFlow(on, spd) {
    if (spd) FLOW.spd = +spd > 0 ? +spd : 1;
    var want = !!on;
    if (want === FLOW.on) return FLOW.on;
    FLOW.on = want;
    FLOW.acc = 0;
    FLOW.last = 0;
    if (want) {
      if (!FLOW.raf) FLOW.raf = requestAnimationFrame(flowStep);
    } else {
      if (FLOW.raf) { cancelAnimationFrame(FLOW.raf); FLOW.raf = 0; }
    }
    return FLOW.on;
  }

  global.TDView = {
    init: init,
    configure: configure,
    draw: draw,
    orbit: orbit,
    pan: pan,
    zoomBy: zoomBy,
    setCut: setCut,
    /* 换窗口大小：setWindow(2|4|8) 区块 (Change the window size in chunks) */
    setWindow: setWindow,
    window: function () { return { nx: S.winNx, nz: S.winNz }; },
    /* 外部图集：setAtlas(canvas, tiles) (Outside atlas: setAtlas(canvas, tiles)) */
    setAtlas: setAtlas,
    look: look,
    /* 时间流逝开关：setFlow(是否走, 倍数) / flow() 查状态 (Time flow switch: setFlow(on, speed) / flow() to read state) */
    setFlow: setFlow,
    flow: function () { return { on: FLOW.on, spd: FLOW.spd }; },
    /* 换光影预设：off / vv / rt (Switch lighting preset: off / vv / rt) */
    setPreset: function (name) {
      if (name !== 'off' && name !== 'vv' && name !== 'rt') return false;
      if (S.preset === name) return true;
      S.preset = name;
      applyEngine();
      /* 阴影贴图是跟着预设计建的一次性资源，预设换了才重建 (The shadow map is a one-off resource per preset, so only rebuild it when the preset changes) */
      if (S.preset !== 'off' && S.view && S.view.setShadow) { try { S.view.setShadow(1024); } catch (e) {} }
      S.needsRedraw = 2;
      return true;
    },
    /* 换时间：直接给游戏刻 0~24000 (Set the time: pass game ticks 0-24000) */
    setTime: applyTime,
    clockOf: clockOf,
    reset: reset,
    hit: hit,
    info: info,
    ready: function () { return !!S.ready; },
    state: S,
  };
})(window);
