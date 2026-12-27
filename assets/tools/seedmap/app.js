/* ===================================================================
 * app.js —— 种子查询器界面：地图 / 3D / 结构列表（* app.js -- seed viewer UI: map / 3D / structure list）
 * =================================================================== */
(function () {
  'use strict';
  var SC = window.SeedCore;
  var $ = function (id) { return document.getElementById(id); };

  var VERSIONS = {
    java: [
      '1.19', '1.19.2', '1.19.3', '1.19.4',
      '1.20', '1.20.2', '1.20.4', '1.20.5', '1.20.6',
      '1.21', '1.21.1', '1.21.2', '1.21.3', '1.21.4', '1.21.5', '1.21.6', '1.21.7', '1.21.8',
      '1.21.9', '1.21.10',
      '1.22', '1.23', '1.24', '1.25', '1.26', '1.26.4',
    ],
    bedrock: [
      '1.19.0', '1.19.2', '1.19.10', '1.19.20', '1.19.30', '1.19.40', '1.19.50', '1.19.60', '1.19.70', '1.19.80',
      '1.20.0', '1.20.10', '1.20.15', '1.20.30', '1.20.40', '1.20.50', '1.20.60', '1.20.70', '1.20.80',
      '1.21.0', '1.21.20', '1.21.30', '1.21.40', '1.21.50', '1.21.60', '1.21.70', '1.21.80', '1.21.90',
      '1.22.0', '1.23.0', '1.24.0', '1.25.0', '1.26.0', '1.26.70',
    ],
  };
  /* 逐区块判定的两类默认不查，不然几百个点把地图糊死 (The two per-chunk categories are off by default, otherwise hundreds of dots smother the map) */
  var DENSE_OFF = ['buried_treasure', 'mineshaft'];
  var RADII = [8, 16, 32, 64, 128];

  var DIMS = {
    overworld: { name: '主世界', short: '主世界', span: 32 },
    nether: { name: '下界', short: '下界', span: 16 },
    end: { name: '末地', short: '末地', span: 16 },
    end_outer: { name: '末地外岛', short: '外岛', span: 16 },
  };
  var st = {
    edition: 'java',
    dim: 'overworld',
    version: '1.26.4',
    seedText: '',
    seed: null,
    cx: 0, cz: 0,
    radius: 32,
    only: null,          /* null = 全部 (null = all) */
    list: [],
    view: 'map',
    yaw: Math.PI / 4,
    tilt: 0.55,
    zoom: 1,
    panX: 0, panZ: 0,       /* 3D 里双指平移出来的视点偏移（方块） (View offset (in blocks) produced by two-finger panning in 3D) */
    cut: 0,                 /* 3D 剖切高度，0 = 不剖 (3D cut height, 0 = no cut) */
    td3: 'chunk',           /* 3D 模式：chunk 区块级体素 / far 远景高度图 (3D mode: chunk = chunk-level voxels / far = wide height map) */
    interacting: false,
    dragging: false,
    sel: -1,
    focus: null,            /* 正在细看的结构（点了结构柱才有） (The structure being inspected (only set once a marker is clicked)) */
    focusBoxes: null, focusId: null,
    smode: 'out',           /* 结构视图：out 看外部 / in 看内部 (Structure view: out for the exterior / in for the interior) */
    szoom: 1,
    _sp: [],                /* 结构柱的屏幕坐标，点选用 (Screen coordinates of structure markers, used for picking) */
    mapCache: null,
    lastMs: 0,
  };

  /* ---------- 存储 ---------- (---------- storage ----------) */
  function save() {
    try {
      localStorage.setItem('mctSeedmap', JSON.stringify({
        e: st.edition, v: st.version, s: st.seedText, d: st.dim,
        cx: st.cx, cz: st.cz, r: st.radius, view: st.view,
      }));
    } catch (e) {}
  }
  function load() {
    try {
      var raw = localStorage.getItem('mctSeedmap');
      if (!raw) return;
      var o = JSON.parse(raw);
      if (o.e) st.edition = o.e;
      if (o.v && VERSIONS[st.edition].indexOf(o.v) >= 0) st.version = o.v;
      if (o.d && DIMS[o.d]) st.dim = o.d;
      if (o.s) st.seedText = o.s;
      if (typeof o.cx === 'number') st.cx = o.cx;
      if (typeof o.cz === 'number') st.cz = o.cz;
      if (RADII.indexOf(o.r) >= 0) st.radius = o.r;
      if (o.view) st.view = o.view;
    } catch (e) {}
  }

  /* ---------- 小工具 ---------- (---------- helpers ----------) */
  var toastEl;
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'toast';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { toastEl.classList.remove('on'); }, 1600);
  }

  function copyText(text) {
    var str = String(text);
    try {
      if (window.McExt && typeof window.McExt.copyText === 'function') {
        var r = window.McExt.copyText(str);
        if (r !== false) return true;
      }
    } catch (e) {}
    try {
      if (window.mctCopy && window.mctCopy(str) !== false) return true;
    } catch (e) {}
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(str);
        return true;
      }
    } catch (e) {}
    try {
      var ta = document.createElement('textarea');
      ta.value = str;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) {}
    return false;
  }

  function fmt(n) { return n.toLocaleString('en-US'); }

  /* ---------- 结构筛选 chip ---------- (---------- structure filter chips ----------) */
  function allStructIds() {
    var ids = SC.structsFor(st.version, st.dim).map(function (x) { return x.id; });
    if (st.dim === 'overworld') ids.push('stronghold');
    return ids;
  }
  /* 当前生效的结构集合：st.only 为 null 时 = 全部（密集两类默认关） (The active structure set: null in st.only means all (the two dense categories are off by default)) */
  function effectiveOnly() {
    if (st.only) return st.only.slice();
    return allStructIds().filter(function (id) { return DENSE_OFF.indexOf(id) < 0; });
  }
  function renderChips() {
    var box = $('structChips');
    var avail = SC.structsFor(st.version, st.dim);
    var curIds = effectiveOnly();
    var isAll = st.only === null;
    var html = ['<button class="chip' + (isAll ? ' on' : '') + '" data-all="1">全部结构</button>'];
    for (var i = 0; i < avail.length; i++) {
      var s = avail[i];
      var on = curIds.indexOf(s.id) >= 0;
      var mark = s.dim === 'nether' ? '<em>下界</em>' : (s.dim === 'end' ? '<em>末地</em>' : (s.dense ? '<em>密集</em>' : ''));
      html.push('<button class="chip' + (on ? ' on' : '') + '" data-id="' + s.id + '">' +
        '<i style="background:' + s.color + '"></i>' + s.name + mark + '</button>');
    }
    if (st.dim === 'overworld') {
      html.push('<button class="chip' + (curIds.indexOf('stronghold') >= 0 ? ' on' : '') +
        '" data-id="stronghold"><i style="background:#9fd0ff"></i>要塞</button>');
    }
    box.innerHTML = html.join('');
    var label = $('filterLabel');
    if (label) {
      var bn = SC.biomesFor(st.version, st.dim).length;
      var total = avail.length + (st.dim === 'overworld' ? 1 : 0);
      label.textContent = '结构筛选 · ' + (st.only ? st.only.length + ' 项 / 共 ' + total : '全部（' + total + '，密集 2 类默认关）') +
        ' · 群系 ' + bn + ' 种';
    }
    Array.prototype.forEach.call(box.querySelectorAll('.chip'), function (el) {
      el.onclick = function () {
        if (el.dataset.all) { st.only = null; renderChips(); if (st.seedText) doQuery(); return; }
        var id = el.dataset.id;
        var cur = effectiveOnly();
        var i = cur.indexOf(id);
        if (i >= 0) cur.splice(i, 1); else cur.push(id);
        /* 正好等于默认集合就回到 null（省得存一大串） (Returning exactly to the default set resets to null (avoids storing a long list)) */
        var base = allStructIds().filter(function (x) { return DENSE_OFF.indexOf(x) < 0; });
        st.only = (cur.length === base.length && base.every(function (x) { return cur.indexOf(x) >= 0; }))
          ? null : (cur.length ? cur : null);
        renderChips();
        /* 改筛选立刻重算，不用再点一次查询 (Changing a filter recomputes immediately, no second query click) */
        if (st.seedText) doQuery();
      };
    });
  }

  /* ---------- 版本下拉 ---------- (---------- version dropdown ----------) */
  function renderVersions() {
    var sel = $('verSel');
    var badge = $('edBadge');
    if (badge) badge.textContent = st.edition === 'java' ? 'Java' : '基岩';
    var list = VERSIONS[st.edition];
    if (!st.version || list.indexOf(st.version) < 0) st.version = list[list.length - 1];
    sel.innerHTML = list.map(function (v) {
      return '<option value="' + v + '">' + (st.edition === 'java' ? 'Java ' : '基岩 ') + v + '</option>';
    }).join('');
    sel.value = st.version;
  }

  /* ---------- 查询 ---------- (---------- query ----------) */
  /* 换中心 / 换范围 / 换维度后，3D 的平移偏移要归零，否则会看到别处去 (After changing centre / range / dimension the 3D pan offset must reset, otherwise the view drifts elsewhere) */
  function resetView3D() {
    st.panX = 0; st.panZ = 0;
    TD.built = false;
    tdSync.key = '';
  }

  /* ---------- 3D 区块模式 ---------- (---------- 3D chunk mode ----------)
   * 远景那套是「整片地形压成一张高度图」；区块这套是「只画眼前 2×2 区块的真实体素」。（* The wide mode squashes the whole terrain into one height map; chunk mode draws real voxels for the 2x2 chunks in front of you.）
   * 两套共用一个渲染器，切换只是换喂进去的数据。（* Both share one renderer; switching only changes the data fed in.） */
  var tdSync = { key: '' };

  /* 3D 视图刚起来时，把已经拿到的图集补喂一次（顺序反了会只剩色块） (When the 3D view comes up, hand it any atlas already available; otherwise it stays on flat colours) */
  function tdFeedAtlas() {
    if (!window.TDView || !TDView.ready() || !ATLAS) return;
    try { TDView.setAtlas(ATLAS.canvas, ATLAS.tiles); } catch (e) {}
  }

  function tdChunkOn() {
    return st.view === '3d' && st.td3 === 'chunk' && !st.focus && !!(window.TDView && TDView.ready());
  }
  function tdKey() {
    return [st.edition, st.version, st.dim, st.cx, st.cz,
      st.seed ? st.seed.input : '', st.list.length].join('|');
  }
  function tdSyncNow() {
    if (!window.TDView || !TDView.ready()) return false;
    var k = tdKey();
    if (k === tdSync.key) return false;
    var javaSeed = st.seed ? st.seed.java : 0n;
    var bedrockSeed = st.seed ? BigInt(st.seed.bedrock) : 0;
    TDView.configure({
      seed: st.edition === 'java' ? javaSeed : bedrockSeed,
      seedKey: st.seed ? String(st.edition === 'java' ? st.seed.java : st.seed.bedrock) : '0',
      version: st.version, dim: st.dim, cx: st.cx, cz: st.cz, list: st.list,
    });
    /* 窗口档位一起还原，免得切走再回来又变回 2×2 (Restore the window size so switching away and back does not reset it to 2x2) */
    var ws = $('tdWin');
    if (ws && TDView.setWindow) TDView.setWindow(Number(ws.value) | 0 || 2);
    tdFeedAtlas();
    tdSync.key = k;
    return true;
  }
  /* 三个画布叠在同一个舞台里，谁显示谁不显示都在这里定 (Three canvases share one stage; this decides which is visible) */
  function showGl(on) {
    var gl = $('glcv'), ov = $('ovcv'), cv = $('cv'), wrap = $('stageWrap');
    if (!gl || !ov || !cv) return;
    gl.style.display = on ? 'block' : 'none';
    ov.style.display = on ? 'block' : 'none';
    cv.style.display = on ? 'none' : 'block';
    if (!on) wrap.style.height = '';
  }
  function glSize() {
    /* 区块模式里 #cv 是隐藏的，取宽度要用舞台本身，不能取 0 (In chunk mode #cv is hidden, so read the stage width instead of a zero) */
    var w = $('stageWrap').clientWidth || 320;
    var h = Math.min(Math.round(w * 0.98), Math.round(window.innerHeight * 0.56));
    return { w: w, h: h };
  }
  /* 底栏文案跟着当前窗口的区块号走 (The bottom bar text follows the chunk numbers of the current window) */
  function tdTagSync() {
    var tag = $('stageTag');
    if (!tag || !window.TDView || !TDView.ready()) return;
    var inf = TDView.info();
    tag.textContent = inf
      ? ('区块 3D · 区块 ' + inf.chunkX + '~' + (inf.chunkX + inf.nx - 1) + ' / ' + inf.chunkZ + '~' + (inf.chunkZ + inf.nz - 1) +
        ' · ' + (inf.nx * inf.nz) + ' 块 · ' + matText())
      : '区块 3D · 先填种子并查询';
  }

  /* 光影那两排只在区块 3D 用得上，地图 / 远景 / 结构细看都藏起来 (The two lighting rows only matter in chunk 3D; hide them in map, wide and structure views) */
  function syncFxBar() {
    var show = !!(st.view === '3d' && st.td3 === 'chunk' && !st.focus && window.TDView && TDView.ready());
    ['tdWinBar', 'tdFxBar', 'tdFxQuick', 'tdFxChips'].forEach(function (id) {
      var el = $(id);
      if (el) el.classList.toggle('on', show);
    });
    /* 离开区块 3D 就把流逝停掉，别在看不见的地方空转 (Leaving the chunk 3D view stops the time flow instead of spinning unseen) */
    if (!show && window.TDView && TDView.flow && TDView.flow().on) {
      TDView.setFlow(false);
      flowLabel();
    }
    if (show) { fxTickOut(); flowLabel(); }
  }

  /* 流逝按钮上直接写「流逝 / 暂停」，倍速按钮循环 1× → 4× → 16× (The flow button reads 流逝/暂停 and the speed button cycles 1x -> 4x -> 16x) */
  var FLOW_SPDS = [1, 4, 16];
  function flowLabel() {
    var btn = $('tdFlow'), spd = $('tdSpd');
    if (!btn || !window.TDView || !TDView.flow) return;
    var f = TDView.flow();
    btn.textContent = f.on ? '暂停' : '流逝';
    btn.setAttribute('aria-pressed', f.on ? 'true' : 'false');
    if (spd) spd.textContent = f.spd + '×';
  }

  /* 时间读数：钟点 + 游戏刻，外加一句这是白天还是夜里 (Time readout: clock + tick, plus a plain day/night note) */
  /* 按刻说个时间段，别只说白天黑夜 (Name the part of the day from the tick) */
  function phaseOf(t) {
    if (t < 1000) return '刚日出';
    if (t < 11000) return '白天，太阳按刻走';
    if (t < 13500) return '黄昏，太阳落西边';
    if (t < 22500) return '夜里，看得见星星';
    return '快天亮了';
  }

  function fxTickOut() {
    var out = $('tdTickOut');
    if (!out || !window.TDView) return;
    var tk = TDView.state ? TDView.state.ticks : 6000;
    var c = TDView.clockOf(tk);
    out.textContent = c.text + ' · ' + c.tick + ' 刻';
    var hint = $('tdFxHint');
    if (hint) {
      var dim = st.dim === 'overworld' ? '' : '（' + (st.dim === 'nether' ? '下界' : '末地') + '没有天空光，这里只画地形阴影）';
      hint.textContent = TDView.state.preset === 'off'
        ? '光影关着，时间不影响画面' + dim
        : (phaseOf(c.tick) + '，月亮在太阳对面') + dim;
    }
  }

  function tdDrawChunk() {
    var box = glSize();
    var gl = $('glcv'), ov = $('ovcv'), wrap = $('stageWrap');
    gl.style.height = box.h + 'px';
    ov.style.height = box.h + 'px';
    wrap.style.height = box.h + 'px';
    tdSyncNow();
    TDView.draw();
  }

  function doQuery() {
    var norm = SC.normalizeSeed(st.seedText, st.edition);
    if (!norm.ok) {
      toast('先填种子');
      $('seedInput').focus();
      return;
    }
    st.seed = norm;
    var t0 = performance.now();
    var only = st.only;
    if (!only) {
      only = SC.structsFor(st.version).map(function (x) { return x.id; })
        .filter(function (id) { return DENSE_OFF.indexOf(id) < 0; })
        .concat(['stronghold']);
    }
    st.list = SC.locate(norm, {
      edition: st.edition,
      version: st.version,
      centerChunkX: Math.floor(st.cx / 16),
      centerChunkZ: Math.floor(st.cz / 16),
      radiusChunks: st.radius,
      only: only,
      dim: st.dim,
    });
    st.lastMs = Math.round(performance.now() - t0);
    st.sel = -1;
    st.mapCache = null;
    renderList();
    drawStage();
    updateHint();
    save();
  }

  function updateHint() {
    var el = $('hint');
    if (!st.seed) {
      el.innerHTML = '<b>种子必填</b>：数字或文字都行（文字按 Java hashCode 转数字）。填完点查询。';
      return;
    }
    var n = st.list.length;
    var ms = st.lastMs;
    el.innerHTML = '种子 <b>' + esc(st.seed.display) + '</b> · ' +
      (st.edition === 'java' ? 'Java' : '基岩') + ' ' + st.version + ' · ' +
      DIMS[st.dim].name + ' · ' +
      '半径 <b>' + st.radius + ' 区块</b>（' + st.radius * 32 + ' 方块见方）· ' +
      (n ? '命中 <b>' + n + '</b> 处' : (st.dim === 'end' ? '末地主岛没有结构，切「末地外岛」看末地城' : '没命中结构')) +
      ' · 用时 ' + ms + ' ms';
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* ---------- 列表 ---------- (---------- list ----------) */
  function renderList() {
    var box = $('listBox');
    if (!st.seed) {
      box.innerHTML = '<div class="empty">还没有查询结果。<br>填种子 → 点查询 → 这里会按距离排出结构和坐标。</div>';
      return;
    }
    if (!st.list.length) {
      box.innerHTML = '<div class="empty">这个范围里没命中结构。<br>把范围调大（32 → 64 → 128 区块）再试。</div>';
      return;
    }
    var rows = st.list.map(function (it, i) {
      var dimTag = it.dim === 'nether' ? '下界 · ' : (it.dim === 'end' ? '末地 · ' : '');
      var extra = it.id === 'stronghold' ? '第 ' + it.ring + ' 环' : dimTag + '区块 ' + it.chunkX + ', ' + it.chunkZ;
      return '<div class="item" data-i="' + i + '">' +
        '<i style="background:' + it.color + '"></i>' +
        '<div class="nm">' + it.name + '<small>' + extra + ' · X ' + it.x + ' Z ' + it.z + '</small></div>' +
        '<div class="dist">' + fmt(it.dist) + ' 格</div>' +
        '<button class="ghost" data-look="' + i + '">细看</button>' +
        '<button class="ghost" data-go="' + i + '">看</button>' +
        '</div>';
    });
    box.innerHTML = rows.join('');
    Array.prototype.forEach.call(box.querySelectorAll('[data-look]'), function (b) {
      b.onclick = function () {
        var i = Number(b.dataset.look);
        openStruct(st.list[i], i);
      };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-go]'), function (b) {
      b.onclick = function () {
        var i = Number(b.dataset.go);
        st.sel = i;
        st.cx = st.list[i].x;
        st.cz = st.list[i].z;
        $('cx').value = st.cx;
        $('cz').value = st.cz;
        st.mapCache = null;
        setView('map');
        drawStage();
      };
    });
  }

  /* ---------- 视图切换 ---------- (---------- view switch ----------) */
  function setView(v) {
    st.view = v;
    if (st.focus) closeStruct();
    Array.prototype.forEach.call(document.querySelectorAll('.viewtabs button'), function (b) {
      b.classList.toggle('on', b.dataset.view === v);
    });
    $('listWrap').classList.toggle('on', v === 'list');
    $('stageWrap').style.display = v === 'list' ? 'none' : 'block';
    var tb = $('tdBar');
    if (tb) tb.classList.toggle('on', v === '3d');
    drawStage();
    save();
  }

  /* ---------- 地图 ---------- (---------- map ----------) */
  function buildMapCache() {
    var span = st.radius * 32; /* 方块 (Blocks) */
    var N = 88;
    var seedForNoise = st.seed ? (st.edition === 'java' ? st.seed.java : BigInt(st.seed.bedrock)) : 0n;
    var cv = document.createElement('canvas');
    cv.width = N; cv.height = N;
    var ctx = cv.getContext('2d');
    var img = ctx.createImageData(N, N);
    var x0 = st.cx - span / 2, z0 = st.cz - span / 2;
    var step = span / N;
    for (var j = 0; j < N; j++) {
      for (var i = 0; i < N; i++) {
        var wx = x0 + (i + 0.5) * step;
        var wz = z0 + (j + 0.5) * step;
        var b = SC.biomeFor(seedForNoise, wx, wz, st.version, st.dim);
        var h = SC.heightAt(seedForNoise, wx, wz, st.dim);
        var col = SC.BIOME_COLOR[b] || '#5f7a5f';
        var shade = 0.62 + Math.min(0.55, Math.max(-0.25, (h - 62) / 150));
        var rgb = hex2rgb(col);
        var o = (j * N + i) * 4;
        img.data[o] = Math.min(255, rgb[0] * shade);
        img.data[o + 1] = Math.min(255, rgb[1] * shade);
        img.data[o + 2] = Math.min(255, rgb[2] * shade);
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return { cv: cv, span: span, N: N, ver: st.version, dim: st.dim };
  }
  function hex2rgb(h) {
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  }

  function drawMap() {
    var cv = $('cv');
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = cv.clientWidth;
    var hgt = Math.min(w, Math.round(window.innerHeight * 0.56));
    cv.height = Math.round(hgt * dpr);
    cv.style.height = hgt + 'px';
    cv.width = Math.round(w * dpr);
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hgt);

    if (!st.mapCache || st.mapCache.span !== st.radius * 32 || st.mapCache.ver !== st.version || st.mapCache.dim !== st.dim) st.mapCache = buildMapCache();
    var mc = st.mapCache;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(mc.cv, 0, 0, w, hgt);

    /* 网格：每 512 方块一条 (Grid: one line every 512 blocks) */
    ctx.strokeStyle = 'rgba(255,255,255,.055)';
    ctx.lineWidth = 1;
    var span = mc.span;
    var gstep = 512;
    var gx = Math.ceil((st.cx - span / 2) / gstep) * gstep;
    for (; gx < st.cx + span / 2; gx += gstep) {
      var px = ((gx - (st.cx - span / 2)) / span) * w;
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, hgt); ctx.stroke();
    }
    var gz = Math.ceil((st.cz - span / 2) / gstep) * gstep;
    for (; gz < st.cz + span / 2; gz += gstep) {
      var py = ((gz - (st.cz - span / 2)) / span) * hgt;
      ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(w, py); ctx.stroke();
    }

    /* 中心十字 (Centre cross) */
    ctx.strokeStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath();
    ctx.moveTo(w / 2 - 6, hgt / 2); ctx.lineTo(w / 2 + 6, hgt / 2);
    ctx.moveTo(w / 2, hgt / 2 - 6); ctx.lineTo(w / 2, hgt / 2 + 6);
    ctx.stroke();

    /* 结构点 (Structure dots) */
    if (!st.seed) return;
    var toPx = function (bx, bz) {
      return [((bx - (st.cx - span / 2)) / span) * w, ((bz - (st.cz - span / 2)) / span) * hgt];
    };
    var MAP_MAX_POINTS = 160;
    var shown = st.list.length > MAP_MAX_POINTS
      ? st.list.slice(0, MAP_MAX_POINTS)          /* 已按距离排序 (Already sorted by distance) */
      : st.list;
    var selItem = st.sel >= 0 ? st.list[st.sel] : null;
    if (selItem && shown.indexOf(selItem) < 0) shown = shown.concat([selItem]);
    shown.forEach(function (it) {
      var i = st.list.indexOf(it);
      var p = toPx(it.x, it.z);
      if (p[0] < -6 || p[0] > w + 6 || p[1] < -6 || p[1] > hgt + 6) return;
      var base = st.list.length > 80 ? 2.4 : (st.list.length > 40 ? 3.2 : 4);
      var r = i === st.sel ? base + 2 : base;
      /* 主世界圆点 / 下界三角 / 末地菱形，一眼分得开 (Overworld circles / Nether triangles / End diamonds, distinguishable at a glance) */
      ctx.beginPath();
      if (it.dim === 'nether') {
        ctx.moveTo(p[0], p[1] - r - 1);
        ctx.lineTo(p[0] + r + 1, p[1] + r);
        ctx.lineTo(p[0] - r - 1, p[1] + r);
        ctx.closePath();
      } else if (it.dim === 'end') {
        ctx.moveTo(p[0], p[1] - r - 1);
        ctx.lineTo(p[0] + r + 1, p[1]);
        ctx.lineTo(p[0], p[1] + r + 1);
        ctx.lineTo(p[0] - r - 1, p[1]);
        ctx.closePath();
      } else {
        ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
      }
      ctx.fillStyle = it.color;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = i === st.sel ? '#fff' : 'rgba(0,0,0,.55)';
      ctx.stroke();
      if (i === st.sel) {
        ctx.font = '11px system-ui, sans-serif';
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = 'rgba(0,0,0,.75)';
        ctx.lineWidth = 3;
        var label = it.name;
        ctx.strokeText(label, p[0] + 8, p[1] - 6);
        ctx.fillText(label, p[0] + 8, p[1] - 6);
      }
    });
    /* 比例尺 (Scale bar) */
    ctx.font = '10px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.6)';
    ctx.fillText('一格网格 = 512 方块', 8, hgt - 26);
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.fillText(DIMS[st.dim].name + ' · 坐标 X/Z', 8, hgt - 12);
    if (st.list.length > MAP_MAX_POINTS) {
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      ctx.fillText('点太多，只标了最近的 ' + MAP_MAX_POINTS + ' 处 / 共 ' + st.list.length + ' 处', 8, 14);
    }
  }

  /* ---------- 方块材质（复用区块查看器的图集缓存） ---------- (---------- block textures (reusing the chunk viewer's atlas cache) ----------)
   * 区块编辑器把用到的贴图拼成一张图集，存在 IndexedDB：mctoolbox-gl / atlas / atlas-v3。（* The chunk editor stitches the textures it uses into one atlas stored in IndexedDB: mctoolbox-gl / atlas / atlas-v3.）
   * 这里直接借那张图集，不再单独发一份贴图。（* That atlas is borrowed here instead of shipping a second set of textures.）
   */
  var ATLAS = null;          /* null=还没试过，false=没有缓存 (null = not tried yet, false = no cache) */
  var ATLAS_LOADING = false;
  var TILE_CACHE = {};

  var KIND_CAND = {
    water: ['water', 'water_still', 'flowing_water', 'water_flow'],
    sand: ['sand'],
    gravel: ['gravel'],
    grass: ['grass_block', 'grass', 'grass_top'],
    snowy: ['snow', 'snow_block', 'snow_layer', 'grass_block', 'grass'],
    stone: ['stone', 'cobblestone'],
    dirt: ['dirt', 'coarse_dirt'],
    podzol: ['podzol'],
    mycel: ['mycelium'],
    moss: ['moss_block'],
    netherrack: ['netherrack', 'nether_rack', 'crimson_nylium', 'warped_nylium'],
    soul_sand: ['soul_sand', 'soul_soil'],
    basalt: ['basalt', 'polished_basalt', 'blackstone'],
    endstone: ['end_stone', 'end_stone_bricks', 'purpur_block'],
  };
  var KIND_RGB = {
    water: [58, 110, 165], sand: [219, 205, 148], gravel: [136, 126, 122],
    grass: [124, 182, 80], snowy: [236, 242, 248], stone: [125, 125, 125],
    dirt: [134, 96, 67], podzol: [91, 63, 24], mycel: [143, 119, 143], moss: [90, 130, 60],
    netherrack: [124, 58, 48], soul_sand: [92, 74, 52], basalt: [77, 77, 88], endstone: [219, 213, 168],
  };

  function kindFor(biome, h) {
    if (st.dim === 'nether') {
      if (biome === '灵魂沙峡谷') return 'soul_sand';
      if (biome === '玄武岩三角洲') return 'basalt';
      return 'netherrack';
    }
    if (st.dim === 'end' || st.dim === 'end_outer') return 'endstone';
    if (h < 53) return 'water';
    if (biome === '沙漠') return 'sand';
    if (biome === '海滩 / 浅海') return h < 58 ? 'sand' : 'grass';
    if (biome === '海洋' || biome === '深海') return h < 56 ? 'sand' : 'gravel';
    if (biome === '雪原 / 冰刺') return 'snowy';
    if (biome === '雪山') return h > 100 ? 'snowy' : 'stone';
    if (biome === '山地 / 尖峰') return h > 118 ? 'snowy' : 'stone';
    if (biome === '荒原') return 'dirt';
    if (biome === '红树林沼泽') return h < 62 ? 'water' : 'grass';
    if (biome === '樱花林') return 'grass';
    if (biome === '苍白之园') return 'grass';
    return 'grass';
  }

  function tileFor(kind) {
    if (!ATLAS) return null;
    if (kind in TILE_CACHE) return TILE_CACHE[kind];
    var names = KIND_CAND[kind] || [];
    var found = null;
    for (var i = 0; i < names.length; i++) {
      var t = ATLAS.tiles.get(names[i]);
      if (t && typeof t.up === 'number' && t.up >= 0) { found = t.up; break; }
    }
    TILE_CACHE[kind] = found;
    return found;
  }

  function loadAtlasOnce() {
    if (ATLAS !== null || ATLAS_LOADING) return;
    if (!window.indexedDB) { ATLAS = false; return; }
    ATLAS_LOADING = true;
    var req = indexedDB.open('mctoolbox-gl', 1);
    req.onupgradeneeded = function () {
      var db = req.result;
      if (!db.objectStoreNames.contains('atlas')) db.createObjectStore('atlas');
    };
    req.onerror = function () {
      ATLAS = false; ATLAS_LOADING = false; netAtlas();
      if (st.view === '3d') drawStage();
    };
    req.onsuccess = function () {
      var db = req.result;
      try {
        var tx = db.transaction('atlas', 'readonly');
        var q = tx.objectStore('atlas').get('atlas-v3');
        tx.oncomplete = function () {
          var rec = q.result;
          if (!rec || !rec.bytes) { ATLAS = false; ATLAS_LOADING = false; netAtlas(); return; }
          var blob = new Blob([rec.bytes], { type: 'image/png' });
          var img = new Image();
          img.onload = function () {
            var c = document.createElement('canvas');
            c.width = rec.w; c.height = rec.h;
            var g = c.getContext('2d');
            g.imageSmoothingEnabled = false;
            g.drawImage(img, 0, 0);
            ATLAS = {
              canvas: c, cell: rec.cell || 32, grid: rec.grid || 16,
              tiles: new Map(rec.tiles || []), packs: rec.packs || [], ts: rec.ts || 0,
            };
            TILE_CACHE = {};
            ATLAS_LOADING = false;
            applyAtlasToViews();
          };
          img.onerror = function () {
            ATLAS = false; ATLAS_LOADING = false; netAtlas();
            if (st.view === '3d') drawStage();
          };
          img.src = URL.createObjectURL(blob);
        };
        tx.onerror = function () {
          ATLAS = false; ATLAS_LOADING = false; netAtlas();
          if (st.view === '3d') drawStage();
        };
      } catch (e) { ATLAS = false; ATLAS_LOADING = false; netAtlas(); }
    };
  }

  /* ---------- 自己从官方开源仓库取贴图 ---------- (---------- fetching the textures ourselves from the official repo ----------)
   * 以前这里只借区块查看器的图集缓存：没打开过区块页，缓存就是空的，3D 便只剩色块。
     (This used to only borrow the chunk viewer's atlas cache; if the chunk page had never been opened the cache was empty and 3D fell back to flat colours.)
   * 现在走和区块查看器完全同一条路：官方示例资源包（Mojang/bedrock-samples）→ terrain_texture.json → 按需下那一张 16×16，
     拼成图集，既喂 2D 远景，也喂 3D 渲染器，顺便写回同一份 IndexedDB 缓存给区块页复用。
     (Now it takes exactly the chunk viewer's route: official sample pack -> terrain_texture.json -> fetch that one 16x16 image -> stitch an atlas,
      feeding both the 2D far view and the 3D renderer, and writing the same IndexedDB cache back for the chunk page to reuse.)
   */
  var NET = { tried: false, busy: false, note: '' };

  /* 「top_群系名」不是真方块，按最近的原版方块贴图顶上 (Biome surface "top_<biome>" entries are not real blocks, so map them to the nearest vanilla block) */
  function topAlias(biome) {
    if (st.dim === 'nether') {
      if (biome === '绯红森林') return 'crimson_nylium';
      if (biome === '诡异森林') return 'warped_nylium';
      if (biome === '灵魂沙峡谷') return 'soul_sand';
      if (biome === '玄武岩三角洲') return 'blackstone';
      return 'netherrack';
    }
    if (biome === '沙漠' || biome === '海滩 / 浅海') return 'sand';
    if (biome === '海洋') return 'gravel';
    if (biome === '深海') return 'sand';
    if (biome === '雪原 / 冰刺' || biome === '雪山') return 'snow_block';
    if (biome === '山地 / 尖峰') return 'stone';
    if (biome === '荒原') return 'red_sand';
    if (biome === '红树林沼泽') return 'mud';
    if (biome === '苍白之园') return 'pale_moss_block';
    if (biome === '沼泽') return 'mud';
    return 'grass_block';
  }

  /* 这一页可能用到的方块名：色表里全部真实方块 + 群系表层借用的别名 (Every block name this page may use: all real blocks in the palette plus the aliases borrowed by biome surfaces) */
  function atlasWanted() {
    var pal = (window.SeedVoxel && SeedVoxel.palette) ? SeedVoxel.palette() : {};
    var real = [], tops = [], seen = {};
    for (var k in pal) {
      if (k.indexOf('top_') === 0) { tops.push(k); continue; }
      if (seen[k]) continue;
      seen[k] = 1; real.push(k);
    }
    tops.forEach(function (t) {
      var a = topAlias(t.slice(4));
      if (!seen[a]) { seen[a] = 1; real.push(a); }
    });
    return { real: real, tops: tops };
  }

  /* 图集换新以后，2D 远景和 3D 都跟着换 (Once the atlas changes, the 2D far view and 3D both follow) */
  function applyAtlasToViews() {
    if (window.TDView && TDView.setAtlas && TDView.ready() && ATLAS) {
      try { TDView.setAtlas(ATLAS.canvas, ATLAS.tiles); } catch (e) {}
    }
    if (st.view === '3d') drawStage();
    else updateHint();
  }

  /* 草地该染什么色：原版草地是绿的，不是群系地图上的那片色（樱花林在地图上是粉的，草地上还是绿的）
     (What colour grass gets: vanilla grass is green, not the colour the biome map shows (a cherry grove is pink on the map but its grass is still green)) */
  var GRASS_TINT = {
    '沼泽': '#6a7039', '红树林沼泽': '#6a7039',
    '樱花林': '#a8d48a',
    '冷原': '#80b497', '针叶林': '#80b497', '雪山': '#80b497',
    '丛林': '#59c93c',
    '萨凡纳': '#bfb755',
  };
  function grassTint(biome) { return GRASS_TINT[biome] || '#91bd59'; }

  /* 草类贴图在原版里是灰度的，靠群系色染上去；这里按群系把那张灰度图染一遍，另存一格
     (Grass-like textures are greyscale in vanilla and get tinted per biome; here each biome's surface gets its own tinted copy in a spare cell)
     判断依据就是「这张图本身有没有颜色」：沙子、雪本来就带色，直接借用不再染 (The test is whether the image already has colour: sand and snow are already coloured, so they are borrowed as-is) */
  function tintBiomeTiles(a, tops) {
    var g = a.canvas.getContext('2d');
    var grid = a.grid, cell = a.cell, maxCell = grid * grid;
    var used = new Set();
    a.tiles.forEach(function (t) {
      [t.up, t.down, t.side].forEach(function (i) { if (i >= 0) used.add(i); });
    });
    var next = maxCell - 1, tinted = 0;
    tops.forEach(function (tn) {
      var src = a.tiles.get(tn);
      if (!src || src.up < 0) return;
      var sx = (src.up % grid) * cell, sy = Math.floor(src.up / grid) * cell;
      var img;
      try { img = g.getImageData(sx, sy, cell, cell); } catch (e) { return; }
      var d = img.data, sat = 0, n = 0;
      for (var i = 0; i < d.length; i += 4) {
        var mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
        sat += mx - mn; n++;
      }
      if (n && sat / n > 14) return;          /* 本身有颜色就别染 (Already coloured, leave it) */
      var rgb = hex2rgb(grassTint(tn.slice(4)));
      while (next >= 0 && used.has(next)) next--;
      if (next < 0) return;
      var id = next--;
      used.add(id);
      var out = g.createImageData(cell, cell);
      for (var j = 0; j < d.length; j += 4) {
        out.data[j] = Math.min(255, d[j] * rgb[0] / 165);
        out.data[j + 1] = Math.min(255, d[j + 1] * rgb[1] / 165);
        out.data[j + 2] = Math.min(255, d[j + 2] * rgb[2] / 165);
        out.data[j + 3] = d[j + 3];
      }
      g.putImageData(out, (id % grid) * cell, Math.floor(id / grid) * cell);
      a.tiles.set(tn, { up: id, down: id, side: id });
      tinted++;
    });
    return tinted;
  }

  /* 写回和区块查看器同一个键，下次开页、去区块页都能直接用 (Write back to the same key the chunk viewer uses, so the next open and the chunk page both reuse it) */
  function saveAtlasRecord(a) {
    try {
      if (!window.indexedDB || !a.canvas.toBlob) return;
      a.canvas.toBlob(function (blob) {
        if (!blob) return;
        var rd = new FileReader();
        rd.onload = function () {
          var req = indexedDB.open('mctoolbox-gl', 1);
          req.onupgradeneeded = function () {
            var db = req.result;
            if (!db.objectStoreNames.contains('atlas')) db.createObjectStore('atlas');
          };
          req.onsuccess = function () {
            try {
              var db = req.result;
              var tx = db.transaction('atlas', 'readwrite');
              tx.objectStore('atlas').put({
                bytes: new Uint8Array(rd.result), w: a.canvas.width, h: a.canvas.height,
                cell: a.cell, grid: a.grid, tiles: Array.from(a.tiles.entries()),
                packs: a.packs || [], ts: Date.now(),
              }, 'atlas-v3');
            } catch (e) {}
          };
        };
        rd.readAsArrayBuffer(blob);
      }, 'image/png');
    } catch (e) {}
  }

  function netAtlas() {
    if (NET.tried) return;
    NET.tried = true;
    var RP = window.MCBE && window.MCBE.RemotePack;
    var RS = window.MCBE && window.MCBE.ResPack;
    if (!RP || !RS) { NET.note = '取图模块没加载'; return; }
    NET.busy = true;
    var want = atlasWanted();
    if (ATLAS === null) ATLAS = false;   /* 先占位，别让画面在这几秒里空着又重画 (Reserve it so the view does not sit empty and then repaint) */
    updateHint();
    RP.open(function (t) { NET.note = t; updateHint(); }).then(function (pack) {
      if (!pack) throw new Error('offline');
      return RS.buildAtlas([pack], want.real, { cell: RS.CELL || 32, grid: RS.GRID || 16 });
    }).then(function (a) {
      if (!a || !a.tiles || !a.tiles.size) throw new Error('empty');
      want.tops.forEach(function (tn) {
        var hit = a.tiles.get(topAlias(tn.slice(4)));
        if (hit) a.tiles.set(tn, hit);
      });
      /* 再给每个群系染一张自己的表层 (Then give every biome its own tinted surface) */
      tintBiomeTiles(a, want.tops);
      ATLAS = {
        canvas: a.canvas, cell: a.cell || 32, grid: a.grid || 16,
        tiles: a.tiles, packs: [RP.NAME], ts: Date.now(), net: true,
      };
      TILE_CACHE = {};
      NET.busy = false; NET.note = '';
      saveAtlasRecord(ATLAS);
      applyAtlasToViews();
    }).catch(function () {
      NET.busy = false;
      NET.note = '在线贴图没取到（可能没网）';
      if (!ATLAS) ATLAS = false;
      applyAtlasToViews();
    });
  }

  /* 材质状态一行字，底栏和提示都用它 (One line of material status, shared by the bottom bar and the hint) */
  function matText() {
    if (NET.busy) return '材质 取官方贴图' + (NET.note ? '·' + NET.note : '…');
    if (ATLAS) return '材质 原版贴图 · ' + ATLAS.tiles.size + ' 格' + (ATLAS.net ? '（官方仓库）' : '（本机缓存）');
    if (NET.note) return '材质 ' + NET.note + '，先用色块';
    return ATLAS === null ? '材质读取中…' : '材质 色块';
  }

  /* ---------- 3D ----------
     * 采样缓存 TD：键 = 种子|维度|版本|中心|范围|剖切|格数。（* Sample cache TD: key = seed|dimension|version|centre|range|cut|cells.）
     * 旋转 / 换角度只重画不重采样，所以拖动是顺的；（* Rotating or changing the angle only redraws without resampling, so dragging is smooth;）
     * 平移和缩放才重建，期间自动降格（st.interacting），松手再补齐。（* panning and zooming rebuild, with a coarser tier during the gesture (st.interacting) and full detail on release.）
     */
    var TD = { key: '', built: false, N: 0, span: 0, step: 0, x0: 0, z0: 0, cvx: 0, czv: 0, hs: null, bs: null, ws: null };
    var TDPIX = { s: 1, k: 0.55, ww: 320, hh: 320 };
    var MIX = 64, MIXB = 64;      /* 高度基准：所有投影都减掉它，地形不会飘 (Height baseline: every projection subtracts it so the terrain does not float) */

    function tdBox() {
      var cv = $('cv');
      var w = cv.clientWidth || 320;
      return { w: w, h: Math.min(Math.round(w * 0.98), Math.round(window.innerHeight * 0.56)) };
    }
    function tdWantN(span) {
      var base = Math.round(span / 10 * Math.sqrt(Math.max(0.5, Math.min(4, st.zoom))));
      if (st.interacting) base = Math.round(base * 0.55);
      return Math.max(40, Math.min(168, base));
    }

    /* 逐格采样：columnAt 一次算完高度+群系，比 heightAt + biomeFor 少算一遍气候 (Per-cell sampling: columnAt computes height and biome in one go, saving one climate pass over heightAt + biomeFor) */
    function tdBuild() {
      var span = Math.round((st.radius * 32) || 256);
      var N = tdWantN(span);
      var vcx = st.cx + (st.panX || 0);
      var vcz = st.cz + (st.panZ || 0);
      var dim = st.dim;
      var seedKey = st.seed ? (st.edition === 'java' ? String(st.seed.java) : String(st.seed.bedrock)) : '0';
      var key = [seedKey, dim, st.version, vcx, vcz, span, N, st.cut | 0].join('|');
      if (key === TD.key && TD.built) return;

      TD.key = key;
      TD.N = N; TD.span = span;
      TD.step = span / N;
      TD.x0 = vcx - span / 2;
      TD.z0 = vcz - span / 2;
      TD.cvx = vcx; TD.czv = vcz;

      var hs = new Float32Array(N * N);
      var bs = new Array(N * N);
      var ws = new Uint8Array(N * N);
      var step = TD.step;
      var cut = st.cut | 0;
      var sfn = st.seed ? (st.edition === 'java' ? st.seed.java : BigInt(st.seed.bedrock)) : 0;
      var ver = st.version;
      for (var j = 0; j < N; j++) {
        var wz = TD.z0 + (j + 0.5) * step;
        for (var i = 0; i < N; i++) {
          var wx = TD.x0 + (i + 0.5) * step;
          var col = SC.columnAt(sfn, wx, wz, ver, dim);
          var h = col.h, bm = col.b;
          var isSea = dim === 'overworld' && (bm === '海洋' || bm === '深海');
          ws[j * N + i] = isSea ? 1 : 0;
          if (dim === 'overworld') h = isSea ? 62 : Math.max(63, h);
          else if (dim === 'end' || dim === 'end_outer') h = (bm === '虚空') ? 0 : h;
          if (cut > 0 && h > cut) h = cut;     /* 剖切：把高处削掉，露出地下 (Cut: shave off the top to reveal the underground) */
          hs[j * N + i] = h;
          bs[j * N + i] = bm;
        }
      }
      TD.hs = hs; TD.bs = bs; TD.ws = ws;
      TD.built = true;
    }

    /* 岩石分层：剖切面和深侧壁用，看得出「挖下去是什么」 (Rock layers: used for the cut face and deep side walls so "what is down there" is visible) */
    function strataRGB(y, dim) {
      if (dim === 'nether') return y < 32 ? [96, 46, 40] : [124, 58, 48];
      if (dim === 'end' || dim === 'end_outer') return [206, 199, 158];
      if (y <= 4) return [62, 62, 64];
      if (y < -1) return [72, 72, 78];
      if (y < 48) return [120, 120, 122];
      if (y < 56) return [104, 100, 96];
      if (y < 62) return [132, 96, 67];
      return [120, 92, 62];
    }

    /* 侧壁：落差大的按岩层切成几段，像被切开的土层/岩层 (Side walls: large drops split into several rock bands, like sliced soil and rock) */
  function wallStrips(ctx, bx, by, dx, dy, h1, h2, lit, cut, topCol, hy) {
    var hi = Math.max(h1, h2), lo = Math.min(h1, h2);
    var yT = (hi - MIX) * hy, yB = (lo - MIX) * hy;
    var strips = (hi - lo) > 10 ? 4 : 1;
    for (var q = 0; q < strips; q++) {
      var t0 = q / strips, t1 = (q + 1) / strips;
      var y0 = yT + (yB - yT) * t0, y1 = yT + (yB - yT) * t1;
      var wy = hi + (lo - hi) * ((t0 + t1) / 2);
      var wc = (cut > 0 || strips > 1) ? strataRGB(wy, st.dim) : topCol;
      ctx.beginPath();
      ctx.moveTo(bx, by - y0);
      ctx.lineTo(bx + dx, by + dy - y0);
      ctx.lineTo(bx + dx, by + dy - y1);
      ctx.lineTo(bx, by - y1);
      ctx.closePath();
      ctx.fillStyle = rgbStr(wc, lit);
      ctx.fill();
    }
  }
  function oreRGB(y, r) {
    if (y < 0) return r < 0.06 ? '#5ee0e6' : (r < 0.12 ? '#c8322c' : null);
    if (y < 20) return r < 0.05 ? '#e8c84a' : (r < 0.10 ? '#c86a2c' : null);
    if (y < 48) return r < 0.05 ? '#c86a2c' : (r < 0.11 ? '#3a3a3c' : null);
    return r < 0.06 ? '#3a3a3c' : null;
  }

  function draw3D() {
      if (st.focus) { drawStructView(); return; }
      tdBuild();
      tdPaint();
    }

    function tdPaint() {
      var cv = $('cv');
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      var box = tdBox();
      var ww = box.w, hh = box.h;
      var pw = Math.round(ww * dpr), ph = Math.round(hh * dpr);
      if (cv.width !== pw) cv.width = pw;
      if (cv.height !== ph) cv.height = ph;
      cv.style.height = hh + 'px';
      var ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, ww, hh);

      var bg = ctx.createLinearGradient(0, 0, 0, hh);
      bg.addColorStop(0, st.dim === 'nether' ? '#2a1010' : (st.dim === 'overworld' ? '#0d1826' : '#0b0a18'));
      bg.addColorStop(1, st.dim === 'nether' ? '#120606' : (st.dim === 'overworld' ? '#060a10' : '#05050c'));
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, ww, hh);

      if (!st.seed) {
        ctx.fillStyle = 'rgba(200,214,232,.5)';
        ctx.font = '13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('填种子并查询后，这里显示地形 3D 预览', ww / 2, hh / 2);
        ctx.textAlign = 'left';
        return;
      }

      var span = TD.span, N = TD.N, step = TD.step;
      var hs = TD.hs, bs = TD.bs, ws = TD.ws;

      /* 水平比例：整块地形对角铺满屏宽；zoom 再放大 (Horizontal scale: the terrain block spans the screen diagonally; zoom scales it further) */
      var s = Math.min(ww, hh * 1.35) / (span * 1.42) * st.zoom;
      var hy = Math.max(0.5, Math.min(2.6, hh / 240));
      MIXB = (cut > 0 && cut < 64) ? cut : 64;   /* 剖切浅于海平面时把画面抬回来 (Lift the view back when the cut is below sea level) */
      var cut = st.cut | 0;
      var cy2 = Math.cos(st.yaw), sy2 = Math.sin(st.yaw);
      var k = st.tilt;
      TDPIX.s = s; TDPIX.k = k; TDPIX.ww = ww; TDPIX.hh = hh;

      var ux = step * cy2 * s, uy = step * sy2 * s * k;
      var vx = -step * sy2 * s, vy = step * cy2 * s * k;
      /* 角 (x0,z0) 在基准高度上的屏幕位置 (Screen position of corner (x0,z0) at the baseline height) */
      var ax0 = ww / 2 + (-span / 2 * cy2 + span / 2 * sy2) * s;
      var ay0 = hh * 0.47 + (-span / 2 * sy2 - span / 2 * cy2) * s * k;

      /* 地形外框底色，免得四周纯黑 (Terrain frame background colour so the surroundings are not pure black) */
      var c1x = ax0, c1y = ay0;
      var c2x = ax0 + ux * N, c2y = ay0 + uy * N;
      var c3x = ax0 + ux * N + vx * N, c3y = ay0 + uy * N + vy * N;
      var c4x = ax0 + vx * N, c4y = ay0 + vy * N;
      ctx.beginPath();
      ctx.moveTo(c1x, c1y); ctx.lineTo(c2x, c2y); ctx.lineTo(c3x, c3y); ctx.lineTo(c4x, c4y);
      ctx.closePath();
      ctx.fillStyle = st.dim === 'nether' ? '#2a1414' : (st.dim === 'overworld' ? '#16241a' : '#0a0a12');
      ctx.fill();

      var tilePx = Math.abs(ux) + Math.abs(uy);
      var useTile = !!ATLAS && !st.dragging && tilePx > 11;
      var eSign = sy2 >= 0 ? 1 : -1;
      var sSign = cy2 >= 0 ? 1 : -1;
      var iFrom = eSign > 0 ? 0 : N - 1, iTo = eSign > 0 ? N : -1;
      var jFrom = sSign > 0 ? 0 : N - 1, jTo = sSign > 0 ? N : -1;

      for (var j = jFrom; j !== jTo; j += sSign) {
        var axj = ax0 + j * vx, ayj = ay0 + j * vy;
        for (var i = iFrom; i !== iTo; i += eSign) {
          var hgt = hs[j * N + i];
          if (!(hgt > 0)) continue;                    /* 末地虚空 / 无数据 (End void / no data) */
          var ax = axj + i * ux, ay = ayj + i * uy;
          var tY = (hgt - MIX) * hy;

          var col = hex2rgb(SC.BIOME_COLOR[bs[j * N + i]] || '#5f7a5f');
          if (st.dim === 'overworld') {
            if (hgt > 150) col = mixRGB(col, [228, 234, 240], Math.min(0.62, (hgt - 150) / 60));
            if (hgt < 54) col = mixRGB(col, [46, 78, 118], Math.min(0.66, (54 - hgt) / 16));
          }
          var sliced = cut > 0 && hgt >= cut - 0.001 && hgt > 0;

          var kind = ws[j * N + i] ? 'water' : kindFor(bs[j * N + i], hgt);
          var kcol = KIND_RGB[kind] || col;
          if (!ATLAS) col = kcol;
          /* 削平的那层统一显示岩层色（放最后，别被水色盖掉），相邻格交替一点明暗像石头纹理 (The shaved layer shows a uniform rock colour (drawn last so water does not cover it), with slight alternating brightness like stone texture) */
          if (sliced) col = strataRGB(cut, st.dim);

          /* 坡向明暗 (Slope shading) */
          var hl2 = hs[j * N + (i > 0 ? i - 1 : i)];
          var hr2 = hs[j * N + (i < N - 1 ? i + 1 : i)];
          var hu2 = hs[(j > 0 ? j - 1 : j) * N + i];
          var hd2 = hs[(j < N - 1 ? j + 1 : j) * N + i];
          var nx2 = (hl2 - hr2) / (2 * step);
          var nz2 = (hu2 - hd2) / (2 * step);
          var nlen = Math.sqrt(nx2 * nx2 + 1 + nz2 * nz2) || 1;
          var dot = (-nx2 * 0.42 + 0.82 - nz2 * 0.38) / nlen;
          var lit = 0.63 + 0.37 * Math.max(0, Math.min(1, dot)) + Math.max(-0.05, Math.min(0.08, (hgt - 64) / 1200));
          if (sliced) lit *= ((i + j) & 1) ? 0.93 : 1.03;

          var x1 = ax, y1 = ay - tY;
          var x2 = ax + ux, y2 = ay + uy - tY;
          var x3 = ax + ux + vx, y3 = ay + uy + vy - tY;
          var x4 = ax + vx, y4 = ay + vy - tY;

          /* 侧壁：只画朝向观察者的一侧，按深度顺序先画远的，近的会自然盖住 (Side walls: draw only the side facing the viewer, far ones first by depth, near ones naturally covering) */
          var nI = i + eSign;
          var hE = (nI >= 0 && nI < N) ? hs[j * N + nI] : hgt;
          if (Math.abs(hE - hgt) > 0.35) {
            var ex = eSign > 0 ? ux : 0, ey = eSign > 0 ? uy : 0;
            wallStrips(ctx, ax + ex, ay + ey, vx, vy, hgt, hE, lit * 0.6, cut, ATLAS ? kcol : col, hy);
          }
          var nJ = j + sSign;
          var hS = (nJ >= 0 && nJ < N) ? hs[nJ * N + i] : hgt;
          if (Math.abs(hS - hgt) > 0.35) {
            var fx = sSign > 0 ? vx : 0, fy = sSign > 0 ? vy : 0;
            wallStrips(ctx, ax + fx, ay + fy, ux, uy, hgt, hS, lit * 0.46, cut, ATLAS ? kcol : col, hy);
          }

          /* 顶面 (Top faces) */
          var tid = useTile ? tileFor(kind) : null;
          ctx.beginPath();
          ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
          ctx.closePath();
          if (tid !== null && ATLAS) {
            ctx.save();
            ctx.clip();
            ctx.transform(x2 - x1, y2 - y1, x4 - x1, y4 - y1, x1, y1);
            ctx.imageSmoothingEnabled = false;
            var sxT = (tid % ATLAS.grid) * ATLAS.cell;
            var syT = Math.floor(tid / ATLAS.grid) * ATLAS.cell;
            ctx.drawImage(ATLAS.canvas, sxT, syT, ATLAS.cell, ATLAS.cell, 0, 0, 1, 1);
            ctx.restore();
            if (lit < 0.92) {
              ctx.beginPath();
              ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
              ctx.closePath();
              ctx.fillStyle = 'rgba(0,0,0,' + Math.min(0.4, (0.95 - lit) * 0.8).toFixed(3) + ')';
              ctx.fill();
            }
          } else {
            ctx.fillStyle = rgbStr(col, lit);
            ctx.fill();
            /* 同色细描边：填掉格与格之间的缝 (Thin outlines in the same colour filling the seams between cells) */
            if (!st.dragging && tilePx > 2.5) {
              ctx.strokeStyle = ctx.fillStyle;
              ctx.lineWidth = 1;
              ctx.stroke();
            }
          }
          /* 剖切模式：切面上点几颗矿，看得出「地下有什么」 (Cut mode: scatter a few ore specks on the cut face so "what is underground" is visible) */
          if (sliced && !st.dragging && tilePx > 5) {
            var rr = (((i * 73856093) ^ (j * 19349663)) >>> 0) % 1000 / 1000;
            var oc = oreRGB(cut, rr);
            if (oc) {
              var mxp = (x1 + x2 + x3 + x4) / 4, myp = (y1 + y2 + y3 + y4) / 4;
              ctx.fillStyle = oc;
              ctx.beginPath();
              ctx.arc(mxp, myp, Math.min(3, Math.max(1, tilePx * 0.16)), 0, 6.2832);
              ctx.fill();
            }
          }
        }
      }

      /* 海平面：只描边，不铺满，免得盖住地下 (Sea level: outline only, not filled, so the underground is not covered) */
      if (st.dim === 'overworld') {
        var seaY = (62 - MIX) * hy;
        ctx.beginPath();
        ctx.moveTo(c1x, c1y - seaY); ctx.lineTo(c2x, c2y - seaY);
        ctx.lineTo(c3x, c3y - seaY); ctx.lineTo(c4x, c4y - seaY);
        ctx.closePath();
        ctx.strokeStyle = 'rgba(120,190,255,.20)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      /* 结构点：立柱高度按范围缩放，太密就只剩点 (Structure dots: pillar height scales with range; when too dense only dots remain) */
      var colH = Math.max(5, Math.min(24, span / 40));
      var vcx = TD.cvx, vcz = TD.czv, half = span / 2;
      /* 中心点的屏幕基准，跟地形同一条投影式子（原来写死 0.58，和地形差半屏） (Screen baseline for the centre dot, using the same projection as the terrain (it used to be hard-coded at 0.58, half a screen off)) */
      var baseX = ax0 + (ux + vx) * N / 2;
      var baseY = ay0 + (uy + vy) * N / 2;
      var spMarks = [];
      st._sp = spMarks;
      var sfn2 = st.seed ? (st.edition === 'java' ? st.seed.java : BigInt(st.seed.bedrock)) : 0;
      st.list.forEach(function (it, idx) {
        var dx2 = it.x - vcx, dz2 = it.z - vcz;
        if (Math.abs(dx2) > half || Math.abs(dz2) > half) return;
        var bh = SC.heightAt(sfn2, it.x, it.z, st.dim);
        if (cut > 0 && bh > cut) bh = cut;
        if (!(bh > 0)) return;
        var rx = (dx2 * cy2 - dz2 * sy2) * s;
        var rz = (dx2 * sy2 + dz2 * cy2) * s * k;
        var px = baseX + rx, py = baseY + rz;
        var yb = py - (bh - MIX) * hy, yt = yb - colH * Math.max(1, hy) * 0.9;
        ctx.beginPath();
        ctx.moveTo(px, yb); ctx.lineTo(px, yt);
        ctx.strokeStyle = it.color;
        ctx.globalAlpha = idx === st.sel ? 0.95 : 0.62;
        ctx.lineWidth = idx === st.sel ? 2 : 1.2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(px, yt, idx === st.sel ? 4 : 2.4, 0, Math.PI * 2);
        ctx.fillStyle = it.color;
        ctx.fill();
        ctx.globalAlpha = 1;
        spMarks.push({ x: px, y: (yb + yt) / 2, i: idx });
      });

      /* 左下角：范围 / 剖切提示 (Bottom left: range / cut hint) */
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(200,214,232,.5)';
      ctx.fillText((cut > 0 ? ('剖切 y≤' + cut + ' · ') : '') + span + ' 方块见方 · ' + N + '×' + N + ' 采样', 8, hh - 8);
    if (st.dim === 'end' || st.dim === 'end_outer') {
      var solid = 0;
      for (var q2 = 0; q2 < hs.length; q2 += 7) if (hs[q2] > 0) solid++;
      if (solid < (hs.length / 7) * 0.15) {
        ctx.font = '12px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(255,210,140,.85)';
        ctx.textAlign = 'center';
        ctx.fillText('这一片基本是虚空，把中心移到岛上', ww / 2, 22);
        ctx.textAlign = 'left';
      }
    }
    }
  /* ================= 结构细看：外部 / 内部 ================= (================= structure inspection: exterior / interior =================)
   * 每个结构给一套极简体素模型（box 列表：x0,y0,z0,x1,y1,z1,材质）。（* Each structure has a minimal voxel model (a list of boxes: x0,y0,z0,x1,y1,z1,material).）
   * y=0 是地面，负数是地下（试炼密室、地牢墓室）。（* y=0 is the ground, negative is underground (trial chambers, dungeon crypts).）
   * 外部 = 画完整外壳；内部 = 掀掉屋顶 + 去掉朝向你的两面墙，露出里面的东西。（* Exterior = draw the full shell; interior = remove the roof and the two walls facing you to reveal what is inside.）
   */
  var MAT = {
    wood: [162, 118, 64], plank: [196, 156, 100], log: [108, 78, 46],
    stone: [140, 140, 134], brick: [128, 126, 120], cobble: [134, 130, 122],
    sand: [218, 206, 152], sandstone: [230, 216, 158], gravel: [142, 134, 126],
    leaf: [62, 118, 52], grass: [96, 142, 70], dirt: [122, 90, 58],
    water: [58, 108, 162], glass: [150, 200, 220], ice: [182, 220, 240],
    dark: [76, 74, 80], deepslate: [64, 64, 70], blackstone: [50, 46, 48],
    nether: [98, 46, 46], purpur: [152, 122, 172], prismarine: [72, 138, 136],
    gold: [222, 188, 78], copper: [182, 112, 70], red: [158, 62, 54],
    white: [228, 234, 238], crate: [152, 106, 58], iron: [172, 176, 180],
    glow: [250, 216, 122], obsidian: [46, 36, 62], wool: [214, 214, 208]
  };

  function sB(o, x0, y0, z0, x1, y1, z1, m) { o.push([x0, y0, z0, x1, y1, z1, m]); }
  function sWalls(o, cx, cz, w, d, y0, h, m) {
    var x0 = cx - (w >> 1), z0 = cz - (d >> 1), x1 = x0 + w - 1, z1 = z0 + d - 1, y1 = y0 + h - 1;
    sB(o, x0, y0, z0, x1, y1, z0, m);
    sB(o, x0, y0, z1, x1, y1, z1, m);
    sB(o, x0, y0, z0, x0, y1, z1, m);
    sB(o, x1, y0, z0, x1, y1, z1, m);
  }
  function sFloor(o, cx, cz, w, d, y, m) {
    var x0 = cx - (w >> 1), z0 = cz - (d >> 1);
    sB(o, x0, y, z0, x0 + w - 1, y, z0 + d - 1, m);
  }
  function sRoof(o, cx, cz, w, d, y, m, steps) {
    for (var i = 0; i < steps; i++) {
      var ww = w - i * 2, dd = d - i * 2;
      if (ww < 1 || dd < 1) break;
      var x0 = cx - (ww >> 1), z0 = cz - (dd >> 1);
      sB(o, x0, y + i, z0, x0 + ww - 1, y + i, z0 + dd - 1, m);
    }
  }

  var MODELS = {
    /* ---- 主世界 ---- (---- overworld ----) */
    village: function (o) {
      var hs = [[-8, -3, 9, 8], [7, -6, 7, 6], [-2, 8, 7, 7]];
      for (var q = 0; q < hs.length; q++) {
        var cx = hs[q][0], cz = hs[q][1], w = hs[q][2], d = hs[q][3];
        sFloor(o, cx, cz, w, d, 0, 'plank');
        sWalls(o, cx, cz, w, d, 1, 3, 'plank');
        var x0 = cx - (w >> 1), z0 = cz - (d >> 1);
        sB(o, x0, 1, z0, x0, 3, z0, 'log'); sB(o, x0 + w - 1, 1, z0, x0 + w - 1, 3, z0, 'log');
        sB(o, x0, 1, z0 + d - 1, x0, 3, z0 + d - 1, 'log'); sB(o, x0 + w - 1, 1, z0 + d - 1, x0 + w - 1, 3, z0 + d - 1, 'log');
        sRoof(o, cx, cz, w + 1, d + 1, 4, 'wood', 2);
        sB(o, cx - 1, 1, cz + 1, cx, 1, cz + 2, 'red');
        sB(o, cx + 1, 1, cz - 1, cx + 1, 2, cz - 1, 'crate');
        sB(o, cx + 2, 1, cz + 1, cx + 2, 1, cz + 1, 'log');
      }
      sB(o, 0, 0, 0, 2, 1, 2, 'cobble');
      sB(o, 1, 1, 1, 1, 1, 1, 'water');
      sB(o, 0, 2, 0, 0, 4, 0, 'log'); sB(o, 2, 2, 2, 2, 4, 2, 'log');
      sB(o, -1, 4, -1, 3, 4, 3, 'plank');
      sB(o, -5, 0, 1, 0, 0, 2, 'dirt');
      sB(o, 1, 0, 3, 2, 0, 8, 'dirt');
      sB(o, 4, 2, 2, 4, 2, 2, 'glow');
    },
    outpost: function (o) {
      sB(o, -7, 0, -7, 7, 0, 7, 'dirt');
      for (var i = -7; i <= 7; i += 7) {
        for (var j = -7; j <= 7; j += 7) {
          sB(o, i, 1, j, i + 1, 5, j + 1, 'log');
        }
      }
      sB(o, -7, 6, -7, 7, 6, -7, 'plank');
      sB(o, -7, 6, 7, 7, 6, 7, 'plank');
      sB(o, -7, 6, -7, -7, 6, 7, 'plank');
      sB(o, 7, 6, -7, 7, 6, 7, 'plank');
      sB(o, -2, 1, -2, 2, 9, 2, 'plank');
      sB(o, -3, 10, -3, 3, 10, 3, 'wood');
      sB(o, -3, 11, -3, 3, 11, -3, 'wood');
      sB(o, 0, 11, 0, 0, 11, 0, 'crate');
      sB(o, -1, 1, -1, 1, 1, 1, 'crate');
      sB(o, 0, 2, 0, 0, 3, 0, 'glow');
    },
    desert_pyramid: function (o) {
      sB(o, -8, 0, -8, 8, 0, 8, 'sand');
      sB(o, -7, 1, -7, 7, 3, 7, 'sandstone');
      sB(o, -5, 4, -5, 5, 6, 5, 'sandstone');
      sB(o, -3, 7, -3, 3, 8, 3, 'sandstone');
      sB(o, -1, 9, -1, 1, 9, 1, 'gold');
      sB(o, 0, 3, 0, 0, 7, 0, 'gold');
      sB(o, -4, -3, -4, 4, -3, 4, 'sandstone');
      sWalls(o, 0, 0, 9, 9, -3, 3, 'sandstone');
      sB(o, -1, -3, -1, 1, -3, 1, 'glow');
      sB(o, -3, -3, -3, -3, -3, -3, 'crate');
      sB(o, 3, -3, -3, 3, -3, -3, 'crate');
      sB(o, -3, -3, 3, -3, -3, 3, 'crate');
      sB(o, 3, -3, 3, 3, -3, 3, 'crate');
    },
    desert_well: function (o) {
      sB(o, -2, 0, -2, 2, 0, 2, 'sandstone');
      sWalls(o, 0, 0, 3, 3, 1, 1, 'sandstone');
      sB(o, -1, 1, -1, 1, 1, 1, 'water');
      sB(o, -2, 2, -2, -2, 4, -2, 'sandstone');
      sB(o, 2, 2, 2, 2, 4, 2, 'sandstone');
      sB(o, -3, 5, -3, 3, 5, 3, 'sand');
    },
    jungle_temple: function (o) {
      sB(o, -7, 0, -6, 7, 0, 6, 'grass');
      sB(o, -6, 1, -5, 6, 3, 5, 'cobble');
      sB(o, -4, 4, -3, 4, 6, 3, 'cobble');
      sB(o, -2, 7, -1, 2, 8, 1, 'cobble');
      sB(o, 0, 4, 0, 0, 8, 0, 'gold');
      sB(o, 0, 9, 0, 0, 9, 0, 'glow');
      sB(o, -3, 1, 0, 3, 1, 0, 'moss');
      sB(o, -1, 1, -1, 1, 2, 1, 'crate');
      sB(o, -5, 1, -4, -4, 1, -4, 'glow');
    },
    swamp_hut: function (o) {
      sB(o, -4, 0, -4, 4, 0, 4, 'water');
      sB(o, -3, 1, -3, -3, 3, -3, 'log');
      sB(o, 3, 1, -3, 3, 3, -3, 'log');
      sB(o, -3, 1, 3, -3, 3, 3, 'log');
      sB(o, 3, 1, 3, 3, 3, 3, 'log');
      sFloor(o, 0, 0, 7, 7, 3, 'wood');
      sWalls(o, 0, 0, 7, 7, 4, 3, 'wood');
      sRoof(o, 0, 0, 9, 9, 7, 'dark', 2);
      sB(o, -1, 4, -1, 1, 4, 1, 'crate');
      sB(o, 2, 4, 2, 2, 5, 2, 'glow');
    },
    igloo: function (o) {
      sB(o, -4, 0, -4, 4, 0, 4, 'white');
      sB(o, -4, 1, -4, 4, 1, 4, 'white');
      sB(o, -3, 2, -3, 3, 2, 3, 'white');
      sB(o, -2, 3, -2, 2, 3, 2, 'white');
      sB(o, -1, 4, -1, 1, 4, 1, 'white');
      sB(o, 0, 1, 0, 0, 3, 0, 'ice');
      sB(o, -4, -4, -4, 4, -1, 4, 'ice');
      sB(o, -6, -4, -3, -4, -1, 3, 'ice');
      sB(o, -5, -4, 0, -4, -1, 0, 'glow');
      sB(o, 2, -4, 2, 3, -4, 3, 'crate');
    },
    monument: function (o) {
      sB(o, -8, 0, -8, 8, 0, 8, 'sand');
      sB(o, -7, 1, -7, 7, 1, 7, 'prismarine');
      sB(o, -5, 2, -5, 5, 3, 5, 'prismarine');
      sB(o, -2, 4, -2, 2, 7, 2, 'prismarine');
      sB(o, -1, 8, -1, 1, 8, 1, 'gold');
      var c = [[-6, -6], [6, -6], [-6, 6], [6, 6]];
      for (var i = 0; i < 4; i++) {
        sB(o, c[i][0], 2, c[i][1], c[i][0] + 1, 5, c[i][1] + 1, 'prismarine');
        sB(o, c[i][0], 6, c[i][1], c[i][0], 6, c[i][1], 'glow');
      }
      sB(o, -1, 2, -1, 1, 2, 1, 'gold');
      sB(o, 0, 4, 0, 0, 6, 0, 'water');
    },
    mansion: function (o) {
      sB(o, -11, 0, -9, 11, 0, 9, 'cobble');
      for (var f = 0; f < 3; f++) {
        var w = 20 - f * 2, d = 16 - f * 2, y = 1 + f * 4;
        sFloor(o, 0, 0, w, d, y - 1, 'plank');
        sWalls(o, 0, 0, w, d, y, 3, 'dark');
        sRoof(o, 0, 0, w + 3, d + 3, y + 3, 'wood', 1);
        sB(o, -4, y, -3, -2, y, -1, 'crate');
        sB(o, 2, y, 2, 4, y + 1, 3, 'red');
        sB(o, -6, y, 4, -4, y, 5, 'glow');
      }
      sB(o, 9, 1, 7, 11, 13, 9, 'dark');
      sB(o, 9, 14, 7, 11, 14, 9, 'wood');
      sB(o, 10, 15, 8, 10, 15, 8, 'glow');
    },
    ocean_ruins: function (o) {
      sB(o, -1, 0, -1, 1, 0, 1, 'sand');
      sB(o, -4, 0, -3, -2, 1, -1, 'stone');
      sB(o, 2, 0, -2, 4, 2, 0, 'stone');
      sB(o, -1, 0, 2, 1, 1, 4, 'stone');
      sB(o, 3, 0, 3, 3, 0, 3, 'gravel');
      sB(o, -5, 0, 4, -4, 0, 5, 'gravel');
      sB(o, 0, 1, -4, 0, 2, -4, 'gold');
    },
    shipwreck: function (o) {
      sB(o, -5, 0, -2, 5, 1, 2, 'wood');
      sB(o, -6, 2, -2, 6, 2, 2, 'plank');
      sB(o, -6, 2, -3, 6, 3, -3, 'plank');
      sB(o, -6, 2, 3, 6, 3, 3, 'plank');
      sB(o, -6, 4, -3, -6, 4, 3, 'plank');
      sB(o, 6, 4, -3, 6, 4, 3, 'plank');
      sB(o, 0, 3, 0, 0, 9, 0, 'log');
      sB(o, -3, 7, 0, 3, 7, 0, 'white');
      sB(o, -2, 1, 0, -1, 2, 1, 'crate');
      sB(o, 2, 1, -1, 3, 2, 0, 'gold');
      sB(o, -4, 3, 0, -4, 4, 0, 'glow');
    },
    ruined_portal: function (o) {
      sB(o, -3, 0, -3, 3, 0, 3, 'nether');
      sB(o, -2, 1, 0, -2, 5, 0, 'obsidian');
      sB(o, 2, 1, 0, 2, 5, 0, 'obsidian');
      sB(o, -1, 6, 0, 1, 6, 0, 'obsidian');
      sB(o, -1, 1, 0, 1, 1, 0, 'obsidian');
      sB(o, -4, 1, 2, -3, 2, 3, 'cobble');
      sB(o, 3, 1, -2, 4, 3, -1, 'cobble');
      sB(o, 1, 1, 3, 2, 1, 3, 'cobble');
      sB(o, 0, 2, 0, 0, 3, 0, 'glow');
    },
    ancient_city: function (o) {
      sB(o, -14, -1, -14, 14, 0, 14, 'deepslate');
      sWalls(o, 0, 0, 28, 28, 1, 7, 'deepslate');
      sB(o, -2, 1, -2, 2, 3, 2, 'blackstone');
      sB(o, -1, 4, -1, 1, 7, 1, 'blackstone');
      sB(o, -1, 8, -1, 1, 8, 1, 'glow');
      sB(o, -12, 1, -12, 12, 1, -10, 'deepslate');
      sB(o, -12, 1, 10, 12, 1, 12, 'deepslate');
      sB(o, -8, 1, -8, -6, 2, -6, 'crate');
      sB(o, 6, 1, 6, 8, 2, 8, 'crate');
      sB(o, -1, 1, 10, 1, 2, 11, 'red');
    },
    trail_ruins: function (o) {
      sB(o, -5, 0, -5, 5, 0, 5, 'dirt');
      sB(o, -3, 1, -3, 3, 1, 3, 'gravel');
      sB(o, -3, 2, -3, -3, 4, -3, 'brick');
      sB(o, 3, 2, 3, 3, 3, 3, 'brick');
      sB(o, -1, 2, 2, 1, 2, 3, 'brick');
      sB(o, 0, 1, 0, 0, 1, 0, 'crate');
      sB(o, 2, 1, -2, 2, 1, -2, 'copper');
      sB(o, -2, 1, 1, -2, 1, 1, 'glow');
    },
    trial_chambers: function (o) {
      sB(o, -12, -6, -12, 12, -6, 12, 'deepslate');
      sWalls(o, 0, 0, 25, 25, -5, 5, 'copper');
      sB(o, -4, -5, -4, 4, -2, 4, 'brick');
      sB(o, -1, -1, -1, 1, -1, 1, 'gold');
      sB(o, 0, -2, 0, 0, -2, 0, 'glow');
      sB(o, -10, -5, -10, -7, -5, -7, 'crate');
      sB(o, 7, -5, 7, 10, -5, 10, 'crate');
      sB(o, -10, -5, 8, -8, -4, 10, 'iron');
      sB(o, 8, -5, -10, 10, -4, -8, 'iron');
      sB(o, 0, 4, -12, 0, 4, 12, 'glow');
      sB(o, -12, 4, 0, 12, 4, 0, 'glow');
    },
    buried_treasure: function (o) {
      sB(o, -2, 0, -2, 2, 0, 2, 'sand');
      sB(o, 0, -1, 0, 0, -1, 0, 'crate');
      sB(o, 0, -1, 0, 0, -1, 0, 'gold');
    },
    mineshaft: function (o) {
      sB(o, -12, 0, -1, 12, 0, 1, 'gravel');
      for (var x = -10; x <= 10; x += 5) {
        sB(o, x, 1, -1, x, 3, -1, 'log');
        sB(o, x, 1, 1, x, 3, 1, 'log');
        sB(o, x, 4, -1, x, 4, 1, 'log');
      }
      sB(o, -12, 1, 0, 12, 1, 0, 'iron');
      sB(o, 3, 1, 1, 4, 1, 1, 'crate');
      sB(o, -6, 1, -1, -6, 1, 0, 'glow');
      sB(o, 8, 0, -4, 9, 2, -2, 'cobble');
    },
    /* ---- 下界 ---- (---- nether ----) */
    fortress: function (o) {
      sB(o, -10, 0, -2, 10, 0, 2, 'nether');
      sB(o, -10, 0, -3, 10, 0, -3, 'brick');
      sB(o, -10, 0, 3, 10, 0, 3, 'brick');
      for (var x = -8; x <= 8; x += 4) {
        sB(o, x, 1, -3, x, 4, -3, 'brick');
        sB(o, x, 1, 3, x, 4, 3, 'brick');
        sB(o, x, 5, -3, x, 5, 3, 'brick');
      }
      sB(o, 8, 1, -4, 12, 8, 0, 'brick');
      sB(o, 8, 9, -4, 12, 9, 0, 'nether');
      sB(o, 10, 2, -2, 10, 2, -2, 'glow');
      sB(o, 0, 1, 0, 1, 1, 1, 'crate');
    },
    bastion: function (o) {
      sB(o, -9, 0, -7, 9, 0, 7, 'blackstone');
      sWalls(o, 0, 0, 19, 15, 1, 6, 'blackstone');
      sB(o, -3, 1, -3, 3, 3, 3, 'gold');
      sB(o, -2, 4, -2, 2, 5, 2, 'blackstone');
      sB(o, -8, 1, -8, -6, 10, -6, 'blackstone');
      sB(o, 8, -1, 8, 10, 8, 10, 'blackstone');
      sB(o, -1, 1, 4, 1, 2, 5, 'crate');
      sB(o, 5, 1, -5, 6, 2, -4, 'crate');
      sB(o, 9, 9, 9, 9, 9, 9, 'glow');
    },
    /* ---- 末地 ---- (---- end ----) */
    end_city: function (o) {
      sB(o, -5, 0, -5, 5, 0, 5, 'purpur');
      sB(o, -4, 1, -4, 4, 3, 4, 'purpur');
      sB(o, -3, 4, -3, 3, 10, 3, 'purpur');
      sB(o, -2, 11, -2, 2, 12, 2, 'purpur');
      sB(o, -1, 13, -1, 1, 15, 1, 'purpur');
      sB(o, 0, 16, 0, 0, 16, 0, 'glow');
      sB(o, 3, 6, -3, 7, 6, -1, 'purpur');
      sB(o, -7, 8, 1, -3, 8, 3, 'purpur');
      sB(o, -1, 5, -3, 1, 7, 3, 'dark');
      sB(o, 0, 1, 0, 0, 2, 0, 'crate');
      sB(o, 5, 7, -2, 5, 7, -2, 'glow');
    },
    /* 兜底：没登记的结构给个小石台，至少不空 (Fallback: an unregistered structure gets a small stone platform so it is never empty) */
    _fallback: function (o) {
      sB(o, -2, 0, -2, 2, 0, 2, 'stone');
      sB(o, -1, 1, -1, 1, 2, 1, 'cobble');
    }
  };

  function structBoxes(id) {
    var f = MODELS[id] || MODELS._fallback;
    var o = [];
    try { f(o); } catch (e) { o.length = 0; }
    if (!o.length) MODELS._fallback(o);
    return o;
  }

  function stQuad(ctx, a, b, c, d, m, lit) {
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]);
    ctx.closePath();
    ctx.fillStyle = 'rgb(' + Math.min(255, Math.round(m[0] * lit)) + ',' +
      Math.min(255, Math.round(m[1] * lit)) + ',' + Math.min(255, Math.round(m[2] * lit)) + ')';
    ctx.fill();
  }

  function drawStructView() {
    var cv = $('cv');
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var bx = tdBox();
    var ww = bx.w, hh = bx.h;
    if (cv.width !== Math.round(ww * dpr)) cv.width = Math.round(ww * dpr);
    if (cv.height !== Math.round(hh * dpr)) cv.height = Math.round(hh * dpr);
    cv.style.height = hh + 'px';
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ww, hh);

    var bg = ctx.createLinearGradient(0, 0, 0, hh);
    bg.addColorStop(0, '#111c2c');
    bg.addColorStop(1, '#060a11');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, ww, hh);

    var it = st.focus;
    if (!st.focusBoxes || st.focusId !== it.id) { st.focusBoxes = structBoxes(it.id); st.focusId = it.id; }
    var boxes = st.focusBoxes;

    var cy = Math.cos(st.yaw), sy = Math.sin(st.yaw), k = st.tilt, VH = 0.92;
    var mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9, mnz = 1e9, mxz = -1e9;
    for (var q = 0; q < boxes.length; q++) {
      var b = boxes[q];
      if (b[0] < mnx) mnx = b[0]; if (b[3] + 1 > mxx) mxx = b[3] + 1;
      if (b[1] < mny) mny = b[1]; if (b[4] + 1 > mxy) mxy = b[4] + 1;
      if (b[2] < mnz) mnz = b[2]; if (b[5] + 1 > mxz) mxz = b[5] + 1;
    }
    /* 先按 S=1 探一遍包围盒，再定缩放，保证整块结构都进画面 (Probe the bounding box at S=1 first, then decide the scale so the whole structure fits) */
    var pMinX = 1e9, pMaxX = -1e9, pMinY = 1e9, pMaxY = -1e9;
    for (var cxq = 0; cxq < 2; cxq++) {
      for (var cyq = 0; cyq < 2; cyq++) {
        for (var czq = 0; czq < 2; czq++) {
          var X = cxq ? mxx : mnx, Y = cyq ? mxy : mny, Z = czq ? mxz : mnz;
          var sx0 = (X * cy - Z * sy), sy0 = (X * sy + Z * cy) * k - Y * VH;
          if (sx0 < pMinX) pMinX = sx0; if (sx0 > pMaxX) pMaxX = sx0;
          if (sy0 < pMinY) pMinY = sy0; if (sy0 > pMaxY) pMaxY = sy0;
        }
      }
    }
    var bw = Math.max(4, pMaxX - pMinX), bh = Math.max(4, pMaxY - pMinY);
    var S = Math.min(ww * 0.90 / bw, Math.max(90, hh - 58) * 0.88 / bh) * (st.szoom || 1);
    var ox = ww / 2 - (pMinX + pMaxX) / 2 * S;
    var oy = hh * 0.43 - (pMinY + pMaxY) / 2 * S;
    function P(x, y, z) { return [ox + (x * cy - z * sy) * S, oy + (x * sy + z * cy) * S * k - y * S * VH]; }

    /* 地面板 + 网格，让结构有落点 (Ground plate plus grid so the structure has something to stand on) */
    var gx0 = mnx - 3, gx1 = mxx + 3, gz0 = mnz - 3, gz1 = mxz + 3;
    var gY = mxy <= 0 ? mxy : 0;   /* 全在地下的结构，板子当地表盖在顶上 (For fully underground structures the plate covers the top as the surface) */
    stQuad(ctx, P(gx0, gY, gz0), P(gx1, gY, gz0), P(gx1, gY, gz1), P(gx0, gY, gz1), [26, 36, 50], 1);
    ctx.strokeStyle = 'rgba(90,130,180,.16)';
    ctx.lineWidth = 1;
    for (var gx = gx0; gx <= gx1; gx += 4) {
      var a1 = P(gx, gY, gz0), a2 = P(gx, gY, gz1);
      ctx.beginPath(); ctx.moveTo(a1[0], a1[1]); ctx.lineTo(a2[0], a2[1]); ctx.stroke();
    }
    for (var gz = gz0; gz <= gz1; gz += 4) {
      var b1 = P(gx0, gY, gz), b2 = P(gx1, gY, gz);
      ctx.beginPath(); ctx.moveTo(b1[0], b1[1]); ctx.lineTo(b2[0], b2[1]); ctx.stroke();
    }

    var inside = st.smode === 'in';
    var order = boxes.slice().sort(function (A, B) {
      var da = ((A[0] + A[3]) / 2) * sy + ((A[2] + A[5]) / 2) * cy;
      var db = ((B[0] + B[3]) / 2) * sy + ((B[2] + B[5]) / 2) * cy;
      return da - db;
    });
    for (var n = 0; n < order.length; n++) {
      var o1 = order[n];
      var x0 = o1[0], y0 = o1[1], z0 = o1[2], x1 = o1[3] + 1, y1 = o1[4] + 1, z1 = o1[5] + 1;
      var m = MAT[o1[6]] || MAT.stone;
      var nearX = sy > 0, nearZ = cy > 0;
      if (!(inside && nearX)) stQuad(ctx, P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1), m, 0.82);
      if (!(inside && !nearX)) stQuad(ctx, P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), P(x0, y0, z0), m, 0.66);
      if (!(inside && nearZ)) stQuad(ctx, P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), m, 0.58);
      if (!(inside && !nearZ)) stQuad(ctx, P(x1, y0, z0), P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0), m, 0.46);
      if (!inside) stQuad(ctx, P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1), m, 1.0);
    }

    /* 顶部文字 (Title text) */
    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#e6eefc';
    ctx.fillText(it.name + (inside ? ' · 内部' : ' · 外部'), 10, 18);
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = 'rgba(176,198,224,.66)';
    ctx.fillText('X ' + it.x + '   Z ' + it.z + ' · 单指转 · 双指缩放', 10, 34);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(150,175,205,.45)';
    ctx.fillText(inside ? '屋顶和近侧墙已掀开' : '完整外壳，转一圈看四面', ww - 10, hh - 56);
    ctx.textAlign = 'left';
  }

  function openStruct(it, idx) {
    st.sel = idx;
    st.focus = it;
    st.focusBoxes = null; st.focusId = null;
    st.smode = 'out'; st.szoom = 1;
    st.yaw = Math.PI / 4; st.tilt = 0.85;
    $('stBar').classList.add('on');
    var tb = $('tdBar'); if (tb) tb.classList.remove('on');
    stSyncBtns();
    drawStage();
  }
  function closeStruct() {
    st.focus = null; st.focusBoxes = null; st.smode = 'out'; st.szoom = 1;
    var b = $('stBar'); if (b) b.classList.remove('on');
    var tb = $('tdBar'); if (tb && st.view === '3d') tb.classList.add('on');
  }
  function stSyncBtns() {
    var o = $('stOut'), i = $('stIn');
    if (!o) return;
    o.classList.toggle('on', st.smode === 'out');
    i.classList.toggle('on', st.smode === 'in');
  }
  /* 点屏幕找最近的结构柱（容差 26px） (Click the screen to find the nearest structure marker (26px tolerance)) */
  function hitStruct(px, py) {
    var arr = st._sp || [], best = -1, bd = 26;
    for (var q = 0; q < arr.length; q++) {
      var d = Math.hypot(arr[q].x - px, arr[q].y - py);
      if (d < bd) { bd = d; best = arr[q].i; }
    }
    return best;
  }
  function tapAt(clientX, clientY) {
    if (st.focus || st.view !== '3d') return false;
    var r = $('cv').getBoundingClientRect();
    var i = hitStruct(clientX - r.left, clientY - r.top);
    if (i >= 0 && st.list[i]) { openStruct(st.list[i], i); return true; }
    return false;
  }

  function mixRGB(a, b, k) {
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  }
  function rgbStr(c, k) {
    return 'rgb(' + Math.min(255, c[0] * k) + ',' + Math.min(255, c[1] * k) + ',' + Math.min(255, c[2] * k) + ')';
  }

  function drawStage() {
    var tag = $('stageTag');
    if (st.view === 'map') {
      showGl(false);
      syncFxBar();
      buildMapCacheIfNeeded();
      drawMap();
      tag.textContent = '地图 · 中心 X ' + st.cx + ' Z ' + st.cz + ' · ' + (st.radius * 32) + ' 方块见方';
    } else if (st.view === '3d') {
      if (st.focus) {
        /* 结构细看还是 2D 那套：体素视图只管地形，不掺进结构模型 (Structure inspection stays on the 2D path: the voxel view only handles terrain, not structure models) */
        showGl(false);
        syncFxBar();
        drawStructView();
        tag.textContent = '结构细看 · ' + st.focus.name + ' · 单指转 · 双指缩放';
        return;
      }
      if (st.td3 === 'chunk' && window.TDView && TDView.ready()) {
        showGl(true);
        syncFxBar();
        tdDrawChunk();
        tdTagSync();
      } else {
        showGl(false);
        syncFxBar();
        draw3D();
        var farMat = matText();
        tag.textContent = '远景 · 单指转 · 双指平移/缩放 · 点结构柱看里外 · ' + farMat;
      }
    }
  }
  function buildMapCacheIfNeeded() {
    if (!st.mapCache || st.mapCache.span !== st.radius * 32) st.mapCache = buildMapCache();
  }

  /* ---------- 导出 ---------- (---------- export ----------) */
  function exportJson() {
    if (!st.seed) { toast('先查询'); return; }
    var data = {
      tool: '种子查询器',
      edition: st.edition,
      version: st.version,
      seed: st.seed.input,
      seedValue: String(st.edition === 'java' ? st.seed.java : st.seed.bedrock),
      center: { x: st.cx, z: st.cz },
      radiusChunks: st.radius,
      hit: st.list.length,
      structures: st.list.map(function (s) {
        return { name: s.name, id: s.id, x: s.x, z: s.z, chunkX: s.chunkX, chunkZ: s.chunkZ, dist: s.dist };
      }),
      at: new Date().toISOString(),
    };
    var text = JSON.stringify(data, null, 2);
    var ok = copyText(text);
    try {
      var blob = new Blob([text], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'seed-' + st.seed.input.replace(/[^\w-]/g, '_') + '-' + st.edition + '-' + st.version + '.json';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
      toast(ok ? '已导出，同时复制到剪贴板' : '已导出 JSON');
    } catch (e) {
      toast(ok ? '已复制 JSON（导出被拦）' : '复制失败，长按页面可手动选');
    }
  }

  /* ---------- 触摸交互 ---------- (---------- touch interaction ----------) */
  function bindCanvas() {
    var cv = $('cv');
    var start = null, mode = 0;

    function endAll() {
      start = null; mode = 0;
      st.dragging = false;
      if (st.interacting) {
        clearTimeout(endAll.t);
        endAll.t = setTimeout(function () { st.interacting = false; draw3D(); }, 200);
      }
    }

    cv.addEventListener('touchstart', function (e) {
      if (st.view !== '3d') return;
      if (e.touches.length === 1) {
        mode = 1;
        start = { x: e.touches[0].clientX, y: e.touches[0].clientY, yaw: st.yaw, tilt: st.tilt, szoom: st.szoom };
        st.dragging = true;
      } else if (e.touches.length >= 2) {
        mode = 2;
        var t = e.touches;
        start = {
          d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1,
          mx: (t[0].clientX + t[1].clientX) / 2,
          my: (t[0].clientY + t[1].clientY) / 2,
          zoom: st.zoom,
          szoom: st.szoom || 1,
          panX: st.panX || 0, panZ: st.panZ || 0,
        };
        st.dragging = true;
        st.interacting = true;
      }
    }, { passive: true });

    cv.addEventListener('touchmove', function (e) {
      if (st.view !== '3d' || !start) return;
      e.preventDefault();
      if (mode === 1 && e.touches.length === 1) {
        /* 单指：转视角，只重画不重新采样 (One finger: orbit, redraw only without resampling) */
        st.yaw = start.yaw + (e.touches[0].clientX - start.x) * 0.009;
        st.tilt = Math.max(0.10, Math.min(1.15, start.tilt - (e.touches[0].clientY - start.y) * 0.004));
        if (st.focus) drawStructView(); else tdPaint();
      } else if (mode === 2 && e.touches.length >= 2) {
        /* 双指：捏合缩放 + 中点拖动平移 (Two fingers: pinch to zoom plus drag the midpoint to pan) */
        var t = e.touches;
        var d = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1;
        if (st.focus) {
          st.szoom = Math.max(0.55, Math.min(3.5, start.szoom * (d / start.d)));
          drawStructView();
          return;
        }
        st.zoom = Math.max(0.35, Math.min(8, start.zoom * (d / start.d)));
        var mx = (t[0].clientX + t[1].clientX) / 2;
        var my = (t[0].clientY + t[1].clientY) / 2;
        var ps = TDPIX.s || 1, pk = TDPIX.k || 0.55;
        var rx = (mx - start.mx) / ps;
        var rz = (my - start.my) / (ps * pk);
        var cy2 = Math.cos(st.yaw), sy2 = Math.sin(st.yaw);
        st.panX = start.panX - (rx * cy2 + rz * sy2);
        st.panZ = start.panZ - (-rx * sy2 + rz * cy2);
        draw3D();
      }
    }, { passive: false });

    cv.addEventListener('touchend', function (e) {
      if (mode === 1 && start && e.changedTouches && e.changedTouches[0]) {
        var t0 = e.changedTouches[0];
        if (Math.hypot(t0.clientX - start.x, t0.clientY - start.y) < 9) tapAt(t0.clientX, t0.clientY);
      }
      endAll();
    });
    cv.addEventListener('touchcancel', endAll);

    /* 桌面：鼠标拖动旋转 / 滚轮缩放 / 双击回中 (Desktop: drag to rotate / wheel to zoom / double-click to recentre) */
    cv.addEventListener('pointerdown', function (e) {
      if (st.view !== '3d' || e.pointerType !== 'mouse') return;
      mode = 1;
      start = { x: e.clientX, y: e.clientY, yaw: st.yaw, tilt: st.tilt };
      st.dragging = true;
      cv.setPointerCapture && cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener('pointermove', function (e) {
      if (mode !== 1 || st.view !== '3d' || !start || e.pointerType !== 'mouse') return;
      st.yaw = start.yaw + (e.clientX - start.x) * 0.009;
      st.tilt = Math.max(0.10, Math.min(1.15, start.tilt - (e.clientY - start.y) * 0.004));
      if (st.focus) drawStructView(); else tdPaint();
    });
    cv.addEventListener('pointerup', function (e) {
      if (e.pointerType !== 'mouse') return;
      if (mode === 1 && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 9) tapAt(e.clientX, e.clientY);
      endAll();
    });
    cv.addEventListener('pointercancel', function (e) { if (e.pointerType === 'mouse') endAll(); });
    cv.addEventListener('wheel', function (e) {
      if (st.view !== '3d') return;
      e.preventDefault();
      if (st.focus) {
        st.szoom = Math.max(0.55, Math.min(3.5, (st.szoom || 1) * (e.deltaY > 0 ? 0.9 : 1.11)));
        drawStructView();
        return;
      }
      st.zoom = Math.max(0.35, Math.min(8, st.zoom * (e.deltaY > 0 ? 0.9 : 1.11)));
      draw3D();
    }, { passive: false });
    cv.addEventListener('dblclick', function () {
      if (st.view !== '3d') return;
      if (st.focus) { st.szoom = 1; st.yaw = Math.PI / 4; st.tilt = 0.85; drawStructView(); return; }
      st.panX = 0; st.panZ = 0; st.zoom = 1;
      draw3D();
    });
  }

  /* ---------- 3D 区块模式的触摸 / 鼠标 ---------- (---------- touch / mouse for 3D chunk mode ----------)
   * 单指转视角、双指捏合缩放、双指拖平移换区块；（* One finger orbits, pinch zooms, two-finger drag pans and swaps chunks;）
   * 点屏幕边缘的箭头 = 去那个结构细看。（* tapping an edge arrow opens that structure.） */
  function bindGL() {
    var gl = $('glcv');
    if (!gl) return;
    var mode = 0;
    var last = null;
    var downAt = null;

    function loc(clientX, clientY) {
      var r = gl.getBoundingClientRect();
      return { x: clientX - r.left, y: clientY - r.top };
    }
    function tap(p) {
      var idx = TDView.hit(p.x, p.y);
      if (idx >= 0 && st.list[idx]) {
        openStruct(st.list[idx], idx);
        setTimeout(function () { showGl(false); }, 0);
      }
    }

    gl.addEventListener('touchstart', function (e) {
      if (!tdChunkOn()) return;
      var t = e.touches;
      if (t.length === 1) {
        mode = 1;
        var p = loc(t[0].clientX, t[0].clientY);
        last = { x: p.x, y: p.y };
        downAt = { x: p.x, y: p.y };
      } else if (t.length >= 2) {
        mode = 2;
        var a = loc(t[0].clientX, t[0].clientY), b = loc(t[1].clientX, t[1].clientY);
        last = {
          d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2,
        };
        downAt = null;
      }
    }, { passive: true });

    gl.addEventListener('touchmove', function (e) {
      if (!tdChunkOn() || !last) return;
      e.preventDefault();
      var t = e.touches;
      if (mode === 1 && t.length === 1) {
        var p = loc(t[0].clientX, t[0].clientY);
        TDView.orbit(p.x - last.x, p.y - last.y);
        last = { x: p.x, y: p.y };
      } else if (mode === 2 && t.length >= 2) {
        var a = loc(t[0].clientX, t[0].clientY), b = loc(t[1].clientX, t[1].clientY);
        var d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        TDView.zoomBy(d / last.d);
        TDView.pan(mx - last.mx, my - last.my);
        last = { d: d, mx: mx, my: my };
      }
    }, { passive: false });

    gl.addEventListener('touchend', function (e) {
      if (!tdChunkOn()) return;
      if (mode === 1 && downAt && e.changedTouches && e.changedTouches[0]) {
        var p = loc(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
        if (Math.hypot(p.x - downAt.x, p.y - downAt.y) < 10) tap(p);
      }
      if (!e.touches || !e.touches.length) { mode = 0; last = null; downAt = null; }
    });
    gl.addEventListener('touchcancel', function () { mode = 0; last = null; downAt = null; });

    /* 桌面：左键拖动转视角，Shift + 拖动平移，滚轮缩放，双击复位 (Desktop: left-drag orbits, Shift-drag pans, wheel zooms, double-click resets) */
    var drag = null;
    gl.addEventListener('pointerdown', function (e) {
      if (!tdChunkOn() || e.pointerType !== 'mouse') return;
      var p = loc(e.clientX, e.clientY);
      drag = { x: p.x, y: p.y, sx: p.x, sy: p.y, pan: e.shiftKey, moved: 0 };
      gl.setPointerCapture && gl.setPointerCapture(e.pointerId);
    });
    gl.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerType !== 'mouse') return;
      var p = loc(e.clientX, e.clientY);
      var dx = p.x - drag.x, dy = p.y - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.pan) TDView.pan(dx, dy); else TDView.orbit(dx, dy);
      drag.x = p.x; drag.y = p.y;
    });
    gl.addEventListener('pointerup', function (e) {
      if (e.pointerType !== 'mouse') return;
      if (drag && drag.moved < 8) tap({ x: drag.sx, y: drag.sy });
      drag = null;
    });
    gl.addEventListener('pointercancel', function () { drag = null; });
    gl.addEventListener('wheel', function (e) {
      if (!tdChunkOn()) return;
      e.preventDefault();
      TDView.zoomBy(e.deltaY > 0 ? 0.9 : 1.11);
    }, { passive: false });
    gl.addEventListener('dblclick', function () {
      if (!tdChunkOn()) return;
      TDView.reset();
      tdSync.key = '';
    });
  }

  /* ---------- 初始化 ---------- (---------- initialisation ----------) */
  function boot() {
    load();
    /* 先试 WebGL：能开就默认区块级 3D，开不了就退回远景，不把报错糊到用户脸上 (Try WebGL first: chunk-level 3D when it works, the wide view otherwise, without shoving an error at the user) */
    if (window.TDView) {
      if (!TDView.init($('glcv'), $('ovcv'))) st.td3 = 'far';
      else TDView.state.onDraw = tdTagSync;
    } else {
      st.td3 = 'far';
    }
    renderVersions();
    /* 图集一开机就去取：先看本机缓存，没有就去官方仓库拉（以前这个函数压根没被调用过，所以一直是色块）
       (Fetch the atlas at boot: local cache first, the official repo otherwise. This function was never called before, which is why everything stayed flat colours) */
    loadAtlasOnce();

    Array.prototype.forEach.call(document.querySelectorAll('#editionTabs button'), function (b) {
      b.onclick = function () {
        st.edition = b.dataset.ed;
        Array.prototype.forEach.call(document.querySelectorAll('#editionTabs button'), function (x) {
          x.classList.toggle('on', x.dataset.ed === st.edition);
        });
        st.version = VERSIONS[st.edition][VERSIONS[st.edition].length - 1];
        st.only = null;
        resetView3D();
        renderVersions();
        renderChips();
        if (st.seedText) doQuery();
        save();
      };
      b.classList.toggle('on', b.dataset.ed === st.edition);
    });

    Array.prototype.forEach.call(document.querySelectorAll('#dimTabs button'), function (b) {
      b.onclick = function () {
        if (st.dim === b.dataset.dim) return;
        st.dim = b.dataset.dim;
        Array.prototype.forEach.call(document.querySelectorAll('#dimTabs button'), function (x) {
          x.classList.toggle('on', x.dataset.dim === st.dim);
        });
        st.only = null;
        st.sel = -1;
        st.mapCache = null;
        resetView3D();
        /* 外岛在 1000 格以外，中心还在原点附近就自动挪过去 (The outer islands are beyond 1000 blocks, so if the centre is still near the origin move it there automatically) */
        var far = Math.abs(st.cx) < 900 && Math.abs(st.cz) < 900;
        if (st.dim === 'end_outer' && far) {
          st.cx = 1200; st.cz = 1200;
          $('cx').value = st.cx; $('cz').value = st.cz;
          toast('末地外岛在 1000 格以外，中心已挪到 1200, 1200');
        }
        if (st.dim === 'end' && far === false && Math.hypot(st.cx, st.cz) > 400) {
          st.cx = 0; st.cz = 0;
          $('cx').value = 0; $('cz').value = 0;
        }
        renderChips();
        drawStage();
        if (st.seedText) doQuery();
        save();
      };
      b.classList.toggle('on', b.dataset.dim === st.dim);
    });

    $('verSel').onchange = function () {
      /* 版本列表随端变化，值不在当前端里就别改（否则会变成空版本、结构全消失） (The version list changes per platform; do not change a value absent from the current platform (otherwise it becomes an empty version and every structure disappears)) */
      var v = this.value;
      if (!v || VERSIONS[st.edition].indexOf(v) < 0) {
        this.value = st.version;
        return;
      }
      st.version = v;
      st.only = null;
      resetView3D();
      renderChips();
      if (st.seedText) doQuery();
      save();
    };
    $('radSel').innerHTML = RADII.map(function (r) {
      return '<option value="' + r + '">' + r + ' 区块（' + (r * 32) + ' 方块见方）</option>';
    }).join('');
    $('radSel').value = String(st.radius);
    $('radSel').onchange = function () {
      st.radius = Number(this.value);
      st.mapCache = null;
      resetView3D();
      drawStage();
      if (st.seedText) doQuery();
      save();
    };

    $('seedInput').value = st.seedText;
    $('seedInput').oninput = function () {
      st.seedText = this.value;
      $('goBtn').disabled = !this.value.trim();
      save();
    };
    $('goBtn').disabled = !st.seedText.trim();
    $('goBtn').onclick = doQuery;
    $('seedInput').onkeydown = function (e) { if (e.key === 'Enter') doQuery(); };

    $('cx').value = String(st.cx);
    $('cz').value = String(st.cz);
    [$('cx'), $('cz')].forEach(function (el, idx) {
      el.onchange = function () {
        var v = parseInt(el.value, 10) || 0;
        if (idx === 0) st.cx = v; else st.cz = v;
        st.mapCache = null;
        resetView3D();
        if (st.seedText) doQuery(); else drawStage();
        save();
      };
    });

    Array.prototype.forEach.call(document.querySelectorAll('.viewtabs button'), function (b) {
      b.onclick = function () { setView(b.dataset.view); };
    });

    $('filterToggle').onclick = function () {
      var box = $('structChips');
      var open = box.classList.toggle('hide') === false;
      $('filterToggle').classList.toggle('open', open);
    };

    $('cutRange').oninput = function () {
      st.cut = Number(this.value) | 0;
      $('cutVal').textContent = st.cut > 0 ? ('y≤' + st.cut) : '关';
      TD.built = false;
      if (tdChunkOn()) { TDView.setCut(st.cut); tdSync.key = ''; }
      drawStage();
    };
    $('tdSec').onclick = function () {
      /* 一键剖面：压低视角 + 削掉地面，直接看见地层和矿 (One-click section: lower the view and shave the ground to see strata and ore directly) */
      st.cut = 48;
      var r = $('cutRange'); if (r) r.value = 48;
      var v = $('cutVal'); if (v) v.textContent = 'y≤48';
      if (tdChunkOn()) {
        TDView.state.pitch = 0.34;
        TDView.setCut(48);
        TDView.zoomBy(1);
        tdSync.key = '';
      } else {
        st.tilt = 0.20;
        st.zoom = Math.max(st.zoom, 1.6);
      }
      drawStage();
    };

    $('tdReset').onclick = function () {
      st.panX = 0; st.panZ = 0; st.zoom = 1;
      st.yaw = Math.PI / 4; st.tilt = 0.55; st.cut = 0;
      $('cutRange').value = '0';
      $('cutVal').textContent = '关';
      TD.built = false;
      if (window.TDView && TDView.ready()) { TDView.setCut(0); TDView.reset(); tdSync.key = ''; }
      drawStage();
    };

    /* 区块 3D / 远景 切换 (Chunk 3D / wide view switch) */
    function sync3dModeBtns() {
      $('tdChunk').classList.toggle('on', st.td3 === 'chunk');
      $('tdFar').classList.toggle('on', st.td3 !== 'chunk');
    }
    $('tdChunk').onclick = function () {
      if (st.td3 === 'chunk') return;
      st.td3 = 'chunk';
      if (!window.TDView || !TDView.ready()) {
        toast('这台设备的浏览器不支持 WebGL，只能用远景');
        st.td3 = 'far';
      }
      sync3dModeBtns();
      tdSync.key = '';
      drawStage();
    };
    $('tdFar').onclick = function () {
      if (st.td3 === 'far') return;
      st.td3 = 'far';
      sync3dModeBtns();
      drawStage();
    };
    sync3dModeBtns();

    /* 3D 窗口大小：2×2 / 4×4 / 8×8 区块 (3D window size: 2x2 / 4x4 / 8x8 chunks) */
    var winSel = $('tdWin');
    if (winSel) {
      winSel.onchange = function () {
        var n = Number(winSel.value) | 0;
        if (!window.TDView || !TDView.ready()) return;
        TDView.setWindow(n);
        tdSync.key = '';          /* 窗口变了，底栏和舞台标签跟着重算 (The window changed, so refresh the labels) */
        tdTagSync();
        winHint(n);
      };
      winHint(Number(winSel.value) | 0 || 2);
    }
    function winHint(n) {
      var h = $('tdWinHint');
      if (!h) return;
      h.textContent = n <= 2 ? '2×2 看细节 · 8×8 看一整片'
        : (n === 4 ? '4×4 = 16 块，看地形走向' : '8×8 = 64 块，一整片存档');
    }

    /* 光影模式 + 游戏刻时间 (Lighting preset + game tick time) */
    var fxSel = $('tdFx'), tickIn = $('tdTick');
    if (fxSel) {
      fxSel.onchange = function () {
        var ok = !!(window.TDView && TDView.setPreset(fxSel.value));
        if (!ok) {
          toast('这台设备的浏览器跑不动光影，先关着');
          fxSel.value = 'off';
          return;
        }
        fxTickOut();
        if (tdChunkOn()) tdDrawChunk();
      };
    }
    if (tickIn) {
      tickIn.oninput = function () {
        if (!window.TDView || !TDView.ready()) return;
        TDView.setTime(+tickIn.value);
        fxTickOut();
        if (tdChunkOn()) tdDrawChunk();
      };
    }
    var flowBtn = $('tdFlow'), spdBtn = $('tdSpd');
    if (flowBtn) {
      flowBtn.onclick = function () {
        if (!window.TDView || !TDView.ready()) return;
        var f = TDView.flow();
        var want = !f.on;
        if (want && TDView.state.preset === 'off') {
          toast('光影先挑一档，不然时间流逝看不出变化');
        }
        TDView.setFlow(want);
        flowLabel();
      };
    }
    if (spdBtn) {
      spdBtn.onclick = function () {
        if (!window.TDView || !TDView.flow) return;
        var f = TDView.flow();
        var i = FLOW_SPDS.indexOf(f.spd);
        TDView.setFlow(f.on, FLOW_SPDS[(i + 1) % FLOW_SPDS.length]);
        flowLabel();
      };
    }
    [['tdT0', 0], ['tdT6', 6000], ['tdT12', 12000], ['tdT18', 18000]].forEach(function (pair) {
      var el = $(pair[0]);
      if (!el) return;
      el.onclick = function () {
        if (tickIn) tickIn.value = String(pair[1]);
        if (window.TDView && TDView.ready()) {
          TDView.setTime(pair[1]);
          fxTickOut();
          if (tdChunkOn()) tdDrawChunk();
        }
      };
    });
    if (window.TDView && TDView.state) {
      if (fxSel) fxSel.value = TDView.state.preset;
      if (tickIn) tickIn.value = String(TDView.state.ticks);
      fxTickOut();
      flowLabel();
    }
    /* 不管时间是谁改的（按钮、滑杆、还是脚本/对镜），界面读数都跟着走 (Keep the readout in sync no matter who changed the time) */
    window.addEventListener('tdclock', function (ev) {
      var t = ev && ev.detail ? ev.detail.tick : null;
      if (t == null) return;
      if (tickIn) tickIn.value = String(t);
      fxTickOut();
    });

    $('stOut').onclick = function () { st.smode = 'out'; stSyncBtns(); drawStructView(); };
    $('stIn').onclick = function () { st.smode = 'in'; stSyncBtns(); drawStructView(); };
    $('stClose').onclick = function () { closeStruct(); drawStage(); };

    $('btnExport').onclick = exportJson;
    $('btnCopy').onclick = function () {
      if (!st.seed) { toast('先查询'); return; }
      var lines = st.list.slice(0, 12).map(function (s) {
        return s.name + ' X' + s.x + ' Z' + s.z;
      });
      var txt = '种子 ' + st.seed.input + '（' + (st.edition === 'java' ? 'Java' : '基岩') + ' ' + st.version + '）\n' + lines.join('\n');
      toast(copyText(txt) ? '坐标已复制' : '复制失败');
    };

    renderChips();
    bindCanvas();
    bindGL();
    window.addEventListener('resize', function () { st.mapCache = null; drawStage(); });

    if (st.seedText) {
      doQuery();
    } else {
      updateHint();
      renderList();
      setView(st.view);
    }
    setView(st.view);
  }

  /* 调试口：自动化截图 / 自检用，不影响界面 (Debug hooks: for automated screenshots and self-checks, without affecting the UI) */
  window.__seedmap = {
    st: st, TD: TD, drawStage: drawStage, draw3D: draw3D, tdBuild: tdBuild,
    reset: resetView3D, setView: setView, doQuery: doQuery,
    openStruct: openStruct, closeStruct: closeStruct, drawStructView: drawStructView, structBoxes: structBoxes,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();