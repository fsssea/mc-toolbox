/* ===================================================================
 * seedvoxel.js —— 把种子查询器的「每列高度 + 群系」撑成真正的体素（* seedvoxel.js -- inflates the seed viewer's per-column height + biome into real voxels）
 *
 * 为什么要有这一层：（* Why this layer exists:）
 *   种子查询器只有两样东西——每个 XZ 列的地表高度、这一列的群系（气候噪声近似）。（* The seed viewer only has two things: the surface height of each XZ column and that column's biome (a climate-noise approximation).）
 *   区块查看器那边拿的是存档里逐方块的 LevelDB 数据，两边能共用同一个 3D 渲染器，（* The chunk viewer gets per-block LevelDB data from a save; the two sides can share one 3D renderer,）
 *   但不能共用「喂进去的数据」。（* but not the data that is fed in.）
 *   所以这里干的就是「按公开的地层常识把一根柱子补成方块」：（* So this layer does the "fill a column into blocks using public strata knowledge":）
 *     地表 → 该群系的表层方块（草 / 沙 / 雪 / 菌岩 ……）（* surface -> that biome's surface block (grass / sand / snow / nylium ...)）
 *     往下 3 格 → 泥土（沙地是沙 + 砂岩）（* 3 blocks down -> dirt (sand + sandstone in sandy biomes)）
 *     再往下 → 石头；y ≤ 0 变深板岩；y ≤ -60 结 bedrock（* deeper -> stone; y <= 0 becomes deepslate; y <= -60 ends in bedrock）
 *     中间按高度撒矿、按三维噪声开出洞穴（* ore specks by height and caves carved by 3D noise in between）
 *
 * 一句实话：这套地层是「看起来对」，不是逐方块复刻原版。（* To be honest: this strata model looks right rather than replicating vanilla block for block.）
 * 种子里没解密出来的东西（矿脉走向、洞穴形状）本来就是未知的，（* What a seed does not reveal (ore vein layout, cave shapes) is unknown to begin with,）
 * 这里只用确定性哈希给出稳定结果——同一个种子、同一个区块，每次打开长得一样。（* so a deterministic hash gives stable results: the same seed and chunk look the same every time.）
 * =================================================================== */
(function (global) {
  'use strict';

  var SC = global.SeedCore;
  var SEA = 62;          /* 海平面（和 seedcore 的 62 对齐） (Sea level, aligned with 62 in seedcore) */

  function hex2rgb(h) {
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  }

  /* 通用方块颜色：只给「渲染器上色」用，和游戏里的正式贴图无关 (Generic block colours: only used to tint the renderer, unrelated to the game's official textures) */
  var BLOCKS = {
    bedrock: '#26262a',
    stone: '#8f8f8f',
    deepslate: '#4d4d55',
    dirt: '#8a6240',
    sand: '#e2d6a2',
    sandstone: '#d6c78e',
    gravel: '#8a8278',
    clay: '#a8b0bc',
    water: '#2f6fa8',
    snow_block: '#eef6ff',
    ice: '#b8dcf0',
    andesite: '#9c9c9c',
    granite: '#b08070',
    diorite: '#c6c6c6',
    tuff: '#75756c',
    coal_ore: '#4f4f4f',
    iron_ore: '#c09a80',
    copper_ore: '#c07a52',
    gold_ore: '#e2c452',
    redstone_ore: '#b04040',
    lapis_ore: '#3a5fa8',
    diamond_ore: '#59d6cf',
    lava: '#e06a1e',
    netherrack: '#7c3a30',
    soul_sand: '#5c4a34',
    blackstone: '#3a3438',
    basalt: '#4a4a52',
    end_stone: '#d8d0a8',
    obsidian: '#2e2438',
    mud: '#4a3c38',
    moss_block: '#5d7a3a',
    red_sand: '#c0703a',
    terracotta: '#a06048',
  };

  /* ---------- 每列采样缓存 ----------（---------- per-column sampling cache ----------）
   * 一个区块 256 列，采样一次要跑 7 个 fbm，很贵；（* One chunk is 256 columns and one sampling run costs seven fbm calls, which is expensive;）
   * 平移时窗口只会新进一两列区块，缓存命中率很高，所以按区块存，不按列存。（* panning brings in only one or two new chunks, so the hit rate is high and the cache is per chunk rather than per column.） */
  var colCache = new Map();
  var colTick = 0;
  var COL_CAP = 512;

  function chunkColumns(ctx, cx, cz) {
    var key = ctx.seedKey + '|' + ctx.dim + '|' + ctx.version + '|' + cx + '|' + cz;
    var hit = colCache.get(key);
    if (hit) { hit.used = ++colTick; return hit; }
    var hs = new Int16Array(256);
    var bs = new Array(256);
    var i = 0;
    for (var z = 0; z < 16; z++) {
      for (var x = 0; x < 16; x++, i++) {
        var c = SC.columnAt(ctx.seed, cx * 16 + x, cz * 16 + z, ctx.version, ctx.dim);
        var h = c.h;
        if (ctx.dim === 'overworld') {
          var sea = (c.b === '海洋' || c.b === '深海');
          h = sea ? SEA : Math.max(SEA + 1, h);
        } else if (ctx.dim === 'end' || ctx.dim === 'end_outer') {
          h = (c.b === '虚空') ? 0 : h;
        }
        hs[i] = h;
        bs[i] = c.b;
      }
    }
    var rec = { h: hs, b: bs, used: ++colTick };
    colCache.set(key, rec);
    if (colCache.size > COL_CAP) {
      /* 超了就丢最久没用的那批，别让缓存把内存吃掉 (When full, drop the least recently used batch so the cache cannot eat memory) */
      var arr = [];
      colCache.forEach(function (v, k) { arr.push([k, v.used]); });
      arr.sort(function (a, b) { return a[1] - b[1]; });
      for (var n = 0; n < Math.max(8, arr.length >> 2); n++) colCache.delete(arr[n][0]);
    }
    return rec;
  }

  /* ---------- 确定性哈希 / 三维噪声 ----------（---------- deterministic hash / 3D noise ----------） */
  function h32(a, b, c) {
    var h = a * 374761393 + b * 668265263 + c * 1274126177;
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function fade(t) { return t * t * (3 - 2 * t); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  /* 三维值噪声，输出 -1..1；scale 是格子边长（方块） (3D value noise, output -1..1; scale is the cell size in blocks) */
  function noise3(x, y, z, scale, salt) {
    var px = x / scale, py = y / scale, pz = z / scale;
    var x0 = Math.floor(px), y0 = Math.floor(py), z0 = Math.floor(pz);
    var fx = fade(px - x0), fy = fade(py - y0), fz = fade(pz - z0);
    var c000 = h32(x0 + salt, y0, z0), c100 = h32(x0 + 1 + salt, y0, z0);
    var c010 = h32(x0 + salt, y0 + 1, z0), c110 = h32(x0 + 1 + salt, y0 + 1, z0);
    var c001 = h32(x0 + salt, y0, z0 + 1), c101 = h32(x0 + 1 + salt, y0, z0 + 1);
    var c011 = h32(x0 + salt, y0 + 1, z0 + 1), c111 = h32(x0 + 1 + salt, y0 + 1, z0 + 1);
    var x00 = lerp(c000, c100, fx), x10 = lerp(c010, c110, fx);
    var x01 = lerp(c001, c101, fx), x11 = lerp(c011, c111, fx);
    return lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz) * 2 - 1;
  }

  /* 洞穴：两条互相垂直的噪声缝交叉，交点附近挖空，形成通道而不是一堆孤立的洞 (Caves: two perpendicular noise seams cross, and the area near their intersection is carved, forming tunnels instead of isolated holes) */
  function caveAt(x, y, z, salt) {
    var a = noise3(x, y * 1.6, z, 26, salt);
    var b = noise3(z, y * 1.6, x, 34, salt + 7717);
    return (a * a + b * b) < 0.05;
  }

  /* ---------- 表层 / 填充方块 ----------（---------- surface / fill blocks ----------） */
  function surfaceName(biome, h, dim) {
    if (dim === 'end' || dim === 'end_outer') return 'end_stone';
    if (dim === 'nether') {
      if (biome === '灵魂沙峡谷') return 'soul_sand';
      if (biome === '玄武岩三角洲') return 'blackstone';
      return 'top_' + biome;      /* 绯红 / 诡异森林用群系色，和地图一致 (Crimson and warped forests use the biome colour, matching the map) */
    }
    /* 主世界：用群系色当表层，沙漠 / 雪原 / 山地这些本来就有自己的色 (Overworld: use the biome colour for the surface; deserts, snowfields and mountains already have their own colours) */
    if (biome === '沙漠') return 'sand';
    if (biome === '海滩 / 浅海') return 'sand';
    if (biome === '海洋' || biome === '深海') return h < 50 ? 'gravel' : 'sand';
    if (biome === '雪原 / 冰刺' || biome === '雪山') return 'snow_block';
    if (biome === '山地 / 尖峰') return h > 140 ? 'snow_block' : 'stone';
    if (biome === '荒原') return 'red_sand';
    if (biome === '红树林沼泽') return 'mud';
    return 'top_' + biome;
  }

  function fillName(biome, depth, y, dim) {
    if (dim === 'end' || dim === 'end_outer') return depth <= 3 ? 'end_stone' : 0;
    if (dim === 'nether') {
      if (y < SEA - 30) return 'lava';
      return depth <= 1 ? (biome === '玄武岩三角洲' ? 'blackstone' : 'netherrack') : 'netherrack';
    }
    var sandy = (biome === '沙漠' || biome === '海滩 / 浅海' || biome === '海洋' || biome === '深海');
    if (sandy) {
      if (depth <= 4) return 'sand';
      if (depth <= 7) return 'sandstone';
    } else if (depth <= 3) {
      return 'dirt';
    }
    if (y <= -60) return 'bedrock';
    if (y <= 0) return 'deepslate';
    if (y > 120 && depth < 10) return 'stone';
    return 'stone';
  }

  /* 矿石：按高度带撒，越深越值钱，和剖面图里那套逻辑一个意思 (Ores: scattered by height band, more valuable deeper, the same idea as in the section view) */
  function oreName(y, r) {
    if (y > 48) return r < 0.030 ? 'coal_ore' : (r < 0.045 ? 'iron_ore' : (r < 0.055 ? 'copper_ore' : null));
    if (y > 0) return r < 0.014 ? 'iron_ore' : (r < 0.024 ? 'copper_ore' : (r < 0.034 ? 'coal_ore' : null));
    if (y > -48) return r < 0.010 ? 'gold_ore' : (r < 0.018 ? 'redstone_ore' : (r < 0.026 ? 'lapis_ore' : (r < 0.032 ? 'iron_ore' : null)));
    return r < 0.006 ? 'diamond_ore' : (r < 0.012 ? 'redstone_ore' : (r < 0.018 ? 'gold_ore' : null));
  }

  /* ---------- 建一个窗口的体素 ----------（---------- build one window of voxels ----------）
   * 窗口固定 2×2 区块（32×32 方块）——屏幕最多摆四个区块，多了手机扛不住，也没必要。（* The window is a fixed 2x2 chunks (32x32 blocks): at most four chunks on screen, since more would overwhelm a phone and is unnecessary.）
   * 竖直方向只取地表上下一条带（默认 96 格），不建整根 -64..320，网格量差三倍。（* Vertically only a band around the surface (96 blocks by default) is built, not the whole -64..320, cutting the mesh volume by three.）
   */
  function build(opt) {
    var t0 = (global.performance && performance.now) ? performance.now() : Date.now();
    var nx = opt.nx || 2, nz = opt.nz || 2;
    var dim = opt.dim || 'overworld';
    var w = nx * 16, d = nz * 16;
    var seedKey = opt.seedKey || '0';
    var ctx = { seed: opt.seed, version: opt.version, dim: dim, seedKey: seedKey };

    var H = new Int16Array(w * d);
    var B = new Array(w * d);
    var maxH = -999, minH = 999, sumH = 0, solidCols = 0;
    /* 每个窗口区块的平均地表高度：叠加层要把区块名钉在地面上 (Average surface height per window chunk: the overlay pins chunk names to the ground) */
    var chunkTops = [];
    for (var ci0 = 0; ci0 < nx * nz; ci0++) chunkTops.push([0, 0]);

    for (var cz = 0; cz < nz; cz++) {
      for (var cx = 0; cx < nx; cx++) {
        var ch = chunkColumns(ctx, opt.chunkX + cx, opt.chunkZ + cz);
        for (var z = 0; z < 16; z++) {
          for (var x = 0; x < 16; x++) {
            var h = ch.h[z * 16 + x];
            var i = (cz * 16 + z) * w + (cx * 16 + x);
            H[i] = h;
            B[i] = ch.b[z * 16 + x];
            if (h > maxH) maxH = h;
            if (h > 0) { if (h < minH) minH = h; sumH += h; solidCols++; }
            var t = chunkTops[cz * nx + cx];
            t[0] += h; t[1]++;
          }
        }
      }
    }
    for (var ct = 0; ct < chunkTops.length; ct++) {
      chunkTops[ct] = chunkTops[ct][1] ? Math.round(chunkTops[ct][0] / chunkTops[ct][1]) : SEA;
    }
    if (!solidCols) { maxH = SEA; minH = SEA; }
    if (minH === 999) minH = SEA;

    var cut = opt.cut | 0;
    var band = Math.max(12, Math.min(160, opt.band | 0 || 96));
    var yTop = Math.min(320, Math.round(maxH) + 2);
    if (cut > 0) yTop = Math.min(yTop, cut + 1);
    var yBot = Math.max(-64, yTop - band);
    if (cut > 0 && yBot > cut - 8) yBot = Math.max(-64, cut - band);
    var hgt = yTop - yBot + 1;

    var data = new Uint8Array(w * d * hgt);
    var names = [''];
    var ids = Object.create(null);
    function idOf(name) {
      if (!name) return 0;
      var got = ids[name];
      if (got) return got;
      var id = names.length;
      names.push(name);
      ids[name] = id;
      return id;
    }

    var salt = (function () {
      var s = 0, str = String(seedKey) + '|' + dim + '|' + opt.version;
      for (var k = 0; k < str.length; k++) s = (Math.imul(31, s) + str.charCodeAt(k)) | 0;
      return (s & 0x7fffffff) % 100000;
    })();
    var wx0 = opt.chunkX * 16, wz0 = opt.chunkZ * 16;
    var air = 0, solid = 0;

    for (var zz = 0; zz < d; zz++) {
      for (var xx = 0; xx < w; xx++) {
        var ci = zz * w + xx;
        var trueTop = H[ci];
        var top = Math.min(trueTop, yTop);
        var bm = B[ci];
        var isVoid = (dim === 'end' || dim === 'end_outer') && trueTop <= 0;
        if (isVoid) continue;
        var isSea = dim === 'overworld' && (bm === '海洋' || bm === '深海');
        var topName = surfaceName(bm, trueTop, dim);
        var gx = wx0 + xx, gz = wz0 + zz;
        var y = yBot;
        for (; y <= yTop; y++) {
          var name = 0;
          if (y > top) {
            /* 海面以上是空气；海面以下的水体补到 62 (Air above the surface; water body filled up to 62 below it) */
            if (dim === 'overworld' && isSea && y <= SEA) name = idOf('water');
            else if (dim === 'nether' && y <= SEA - 30) name = idOf('lava');
          } else {
            /* 深度按真实地表算：剖切把上面削掉时，剩下的是「地下第几格」，不是新的地表 (Depth from the true surface: cutting the top away leaves "how far underground", not a new surface) */
            var depth = trueTop - y;
            if (depth === 0) name = idOf(topName);
            else {
              var fn = fillName(bm, depth, y, dim);
              if (fn) {
                /* 洞穴只在不靠水的地方开，免得海边整片塌下去 (Caves open only away from water so coastlines do not collapse wholesale) */
                if (dim === 'overworld' && !isSea && depth > 5 && y > -60 && y < trueTop - 4
                  && caveAt(gx, y, gz, salt)) {
                  fn = null;
                }
                if (fn && (fn === 'stone' || fn === 'deepslate')) {
                  var r = h32(gx + 17, y * 7 + 3, gz + 31);
                  if (r < 0.055) {
                    var ore = oreName(y, r);
                    if (ore) fn = ore;
                  }
                }
                if (fn) name = idOf(fn);
              }
            }
          }
          if (name) { data[(y - yBot) * d * w + ci] = name; solid++; } else air++;
        }
      }
    }

    var ms = ((global.performance && performance.now) ? performance.now() : Date.now()) - t0;
    return {
      w: w, d: d, h: hgt, yMin: yBot, yMax: yTop,
      data: data, names: names,
      nx: nx, nz: nz, chunkX: opt.chunkX, chunkZ: opt.chunkZ,
      chunkTops: chunkTops,
      surface: solidCols ? Math.round(sumH / solidCols) : SEA,
      minH: minH, maxH: maxH,
      solid: solid, air: air, ms: Math.round(ms),
    };
  }

  /* 渲染器要的一张「方块名 → 颜色」表：群系表层用 seedcore 的群系色，其余用手写色 (The "block name -> colour" table the renderer needs: biome surfaces use seedcore's biome colours, the rest are hand-written) */
  function palette() {
    var out = Object.create(null);
    for (var k in BLOCKS) out[k] = hex2rgb(BLOCKS[k]);
    var B = SC.BIOMES || [];
    for (var i = 0; i < B.length; i++) {
      out['top_' + B[i].name] = hex2rgb(SC.BIOME_COLOR[B[i].name] || '#7fb463');
    }
    /* 草方块太暗看不清坡，稍微提亮一点 (Grass blocks are too dark to read the slope, so brighten them a touch) */
    return out;
  }

  global.SeedVoxel = {
    SEA: SEA,
    build: build,
    palette: palette,
    caveAt: caveAt,
    noise3: noise3,
    clearCache: function () { colCache.clear(); },
    cacheSize: function () { return colCache.size; },
  };
})(window);
