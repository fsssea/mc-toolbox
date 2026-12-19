/* ===================================================================
 * seedcore.js —— 种子查询器的计算内核（* seedcore.js -- the seed viewer's computation core）
 *
 * 三块：（* Three parts:）
 *   1. JavaRandom（48 位 LCG，用 BigInt 做，保证和 java.util.Random 逐位一致）（* 1. JavaRandom (48-bit LCG, implemented with BigInt so it matches java.util.Random bit for bit)）
 *   2. 结构播撒（RandomSpreadStructurePlacement 的公开参数）（* 2. structure placement (the public parameters of RandomSpreadStructurePlacement)）
 *   3. 气候噪声（multi-noise 的近似实现）：温度 / 湿度 / 大陆性 / 侵蚀 / 怪异度（* 3. climate noise (an approximation of multi-noise): temperature / humidity / continentalness / erosion / weirdness）
 *
 * 精度说明（页面里也写了同样的说明，不藏着）：（* Accuracy notes (the same notes appear in the page; nothing is hidden):）
 *   · Java 1.19+ 的结构位置用官方 RandomSpread 公式，逐位一致（* · Java 1.19+ structure positions use the official RandomSpread formula and match bit for bit）
 *   · 基岩版结构播撒参数未完全公开，用同一模型近似，位置仅供参考（* · Bedrock's structure placement parameters are not fully public, so the same model approximates them and positions are indicative only）
 *   · 群系与地形是把 6 个气候噪声按公开思路简化后的结果，用于看地貌走向，（* · Biomes and terrain approximate the six climate noises by the public approach, good for seeing landform trends,）
 *     不是逐方块复刻。结构位置不受这套近似影响。（* not a per-block replica. Structure positions are unaffected by this approximation.）
 * =================================================================== */
(function (global) {
  'use strict';

  /* ---------------- JavaRandom ---------------- */
  var MASK48 = (1n << 48n) - 1n;

  function JavaRandom(seed) {
    var s = BigInt.asIntN(64, BigInt(seed));
    this.s = (s ^ 0x5DEECE66Dn) & MASK48;
  }
  JavaRandom.prototype.next = function (bits) {
    this.s = (this.s * 0x5DEECE66Dn + 0xBn) & MASK48;
    return Number(this.s >> BigInt(48 - bits));
  };
  JavaRandom.prototype.nextInt = function (bound) {
    if (bound <= 0) throw new Error('bound must be positive');
    if ((bound & -bound) === bound) {
      return Number((BigInt(bound) * BigInt(this.next(31))) >> 31n);
    }
    var bits, val;
    do {
      bits = this.next(31);
      val = bits % bound;
    } while (bits - val + (bound - 1) < 0);
    return val;
  };
  JavaRandom.prototype.nextDouble = function () {
    return ((this.next(26) << 27) + this.next(27)) / 9007199254740992;
  };

  /* Java 的 Math.floorDiv (Java's Math.floorDiv) */
  function floorDiv(a, b) { return Math.floor(a / b); }

  /* 世界种子规整：数字原样（64 位有符号），字符串按 Java String.hashCode (World seed normalisation: numbers as-is (64-bit signed), strings via Java String.hashCode) */
  function normalizeSeed(text, edition) {
    var t = String(text == null ? '' : text).trim();
    if (!t) return { ok: false, why: '种子不能为空' };
    if (/^-?\d+$/.test(t)) {
      var big = BigInt(t);
      var lo = BigInt.asIntN(64, big);
      return {
        ok: true, input: t, kind: 'number',
        java: lo,
        bedrock: Number(BigInt.asIntN(32, big)),
        display: t,
      };
    }
    /* Java String.hashCode：h = 31*h + c，32 位有符号 (Java String.hashCode: h = 31*h + c, 32-bit signed) */
    var h = 0;
    for (var i = 0; i < t.length; i++) {
      h = (Math.imul(31, h) + t.charCodeAt(i)) | 0;
    }
    return {
      ok: true, input: t, kind: 'text',
      java: BigInt(h),
      bedrock: h,
      display: t + '（哈希 ' + h + '）',
    };
  }

  /* ---------------- 结构表 ---------------- (---------------- structure table ----------------)
   * spacing / separation / salt 取自公开的结构集（structure set）参数。（* spacing / separation / salt come from the public structure set parameters.）
   * min 是版本门槛；dim 只有主世界 nether 两种。（* min is the version threshold; dim is only overworld or nether.）
   * 要塞单独用环形模型，不在这张表里。（* Strongholds use a separate ring model and are not in this table.）
   */
  var STRUCTS = [
    /* ---- 主世界（RandomSpread 结构集） ---- (---- overworld (RandomSpread structure sets) ----) */
    { id: 'village', name: '村庄', spacing: 34, sep: 8, salt: 10387312, min: '1.19', color: '#8fd47a' },
    { id: 'outpost', name: '掠夺者前哨', spacing: 32, sep: 8, salt: 165745296, min: '1.19', color: '#d47a7a' },
    { id: 'desert_pyramid', name: '沙漠神殿', spacing: 32, sep: 8, salt: 14357617, min: '1.19', color: '#e0c060' },
    { id: 'desert_well', name: '沙漠水井', spacing: 32, sep: 8, salt: 14357616, min: '1.19', color: '#d8c27a', approx: 1 },
    { id: 'jungle_temple', name: '丛林神庙', spacing: 32, sep: 8, salt: 14357619, min: '1.19', color: '#4fae63' },
    { id: 'swamp_hut', name: '沼泽小屋', spacing: 32, sep: 8, salt: 14357620, min: '1.19', color: '#6b8f5e' },
    { id: 'igloo', name: '雪屋', spacing: 32, sep: 8, salt: 14357618, min: '1.19', color: '#cfe6ff' },
    { id: 'monument', name: '海底神殿', spacing: 32, sep: 5, salt: 10387313, min: '1.19', color: '#4aa3c8' },
    { id: 'mansion', name: '林地府邸', spacing: 80, sep: 20, salt: 10387319, min: '1.19', color: '#9b7ad4' },
    { id: 'ocean_ruins', name: '海底废墟', spacing: 20, sep: 8, salt: 14357621, min: '1.19', color: '#5f8fa8' },
    { id: 'shipwreck', name: '沉船', spacing: 24, sep: 4, salt: 165745295, min: '1.19', color: '#a88b5f' },
    { id: 'ruined_portal', name: '废弃传送门', spacing: 40, sep: 15, salt: 34222645, min: '1.19', color: '#b06fd4', dims: ['overworld', 'nether'] },
    { id: 'ancient_city', name: '远古城市', spacing: 24, sep: 8, salt: 20083232, min: '1.19', color: '#4b6a8a' },
    { id: 'trail_ruins', name: '古迹废墟', spacing: 34, sep: 8, salt: 83469867, min: '1.20', color: '#c9a26b' },
    { id: 'trial_chambers', name: '试炼密室', spacing: 34, sep: 12, salt: 94251327, min: '1.21', color: '#d47ab0' },
    /* 逐区块判定的两类：数量极大，单独走 dense 分支并限量 (The two per-chunk categories: extremely numerous, handled by a separate dense branch with a cap) */
    { id: 'buried_treasure', name: '埋藏宝藏', dense: 'treasure', salt: 1684230979, min: '1.19', color: '#e8d37a', approx: 1 },
    { id: 'mineshaft', name: '废弃矿井', dense: 'mine', rate: 0.004, salt: 1108200444, min: '1.19', color: '#8a8070', approx: 1 },
    /* ---- 下界 ---- (---- nether ----) */
    { id: 'fortress', name: '下界要塞', spacing: 27, sep: 4, salt: 30084232, min: '1.19', color: '#c05050', dim: 'nether' },
    { id: 'bastion', name: '堡垒遗迹', spacing: 27, sep: 4, salt: 30084232, min: '1.19', color: '#8f5a3a', dim: 'nether' },
    /* ---- 末地 ---- (---- end ----) */
    { id: 'end_city', name: '末地城', spacing: 20, sep: 11, salt: 10387313, min: '1.19', color: '#d4c2f0', dim: 'end_outer', approx: 1 },
  ];

  /* 版本比较：'1.19.4' vs '1.20.5' (Version comparison: '1.19.4' vs '1.20.5') */
  function verCmp(a, b) {
    var A = String(a).split('.').map(Number), B = String(b).split('.').map(Number);
    for (var i = 0; i < Math.max(A.length, B.length); i++) {
      var x = A[i] || 0, y = B[i] || 0;
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  }

  /* 结构属于哪个维度 (Which dimension a structure belongs to) */
  function structDim(s) { return s.dim || 'overworld'; }
  function inDim(s, dim) {
    if (!dim) return true;
    if (s.dims) return s.dims.indexOf(dim) >= 0;
    return structDim(s) === dim;
  }

  /* 某个版本 / 某个维度能用哪些结构 (Which structures are available for a version / dimension) */
  function structsFor(version, dim) {
    return STRUCTS.filter(function (s) {
      return verCmp(version, s.min) >= 0 && inDim(s, dim);
    });
  }

  /* 单个结构的潜在区块（RandomSpread） (Potential chunks of a single structure (RandomSpread)) */
  function potentialChunk(seed, spacing, sep, salt, chunkX, chunkZ) {
    var rx = floorDiv(chunkX, spacing);
    var rz = floorDiv(chunkZ, spacing);
    var mixed = BigInt.asIntN(64,
      BigInt(seed) + BigInt(rx) * 341873128712n + BigInt(rz) * 132897987541n + BigInt(salt));
    var rnd = new JavaRandom(mixed);
    var span = spacing - sep;
    var ox = span > 0 ? rnd.nextInt(span) : 0;
    var oz = span > 0 ? rnd.nextInt(span) : 0;
    return { cx: rx * spacing + ox, cz: rz * spacing + oz };
  }

  /* 逐区块判定的结构（埋藏宝藏 / 废弃矿井）：数量太大，限量返回 (Per-chunk structures (buried treasure / abandoned mineshaft): too many, so a capped number is returned) */
  function findDense(seed, st, centerChunkX, centerChunkZ, radiusChunks) {
    var out = [], cap = 90;
    var x0 = centerChunkX - radiusChunks, x1 = centerChunkX + radiusChunks;
    var z0 = centerChunkZ - radiusChunks, z1 = centerChunkZ + radiusChunks;
    /* 宝藏每区块都有，按范围大小跳步取点，让点铺满整块区域而不是挤在一边 (Treasure exists in every chunk, so points are taken with a stride based on the range so they spread over the area instead of bunching up) */
    var stepN = 1;
    if (st.dense === 'treasure') {
      var spanN = radiusChunks * 2 + 1;
      stepN = Math.max(1, Math.round(spanN / 8));
    }
    for (var cx = x0; cx <= x1 && out.length < cap; cx += stepN) {
      for (var cz = z0; cz <= z1 && out.length < cap; cz += stepN) {
        var mixed = BigInt.asIntN(64,
          BigInt(seed) + BigInt(cx) * 341873128712n + BigInt(cz) * 132897987541n + BigInt(st.salt));
        var rnd = new JavaRandom(mixed);
        if (st.dense === 'treasure') {
          var bx = cx * 16 + rnd.nextInt(16), bz = cz * 16 + rnd.nextInt(16);
          out.push({
            id: st.id, name: st.name, color: st.color, approx: 1,
            chunkX: cx, chunkZ: cz, x: bx, z: bz,
            dist: Math.round(Math.hypot(bx - centerChunkX * 16, bz - centerChunkZ * 16)),
          });
        } else {
          if (rnd.nextDouble() < st.rate) {
            var mx = cx * 16 + 8, mz = cz * 16 + 8;
            out.push({
              id: st.id, name: st.name, color: st.color, approx: 1,
              chunkX: cx, chunkZ: cz, x: mx, z: mz,
              dist: Math.round(Math.hypot(mx - centerChunkX * 16, mz - centerChunkZ * 16)),
            });
          }
        }
      }
    }
    return out;
  }

  /* 在半径 radiusChunks（以 centerChunk 为中心）内找某个结构 (Find a structure within radiusChunks (centred on centerChunk)) */
  function findStruct(seed, st, centerChunkX, centerChunkZ, radiusChunks) {
    if (st.dense) return findDense(seed, st, centerChunkX, centerChunkZ, radiusChunks);
    var out = [];
    var seen = Object.create(null);
    var x0 = centerChunkX - radiusChunks, x1 = centerChunkX + radiusChunks;
    var z0 = centerChunkZ - radiusChunks, z1 = centerChunkZ + radiusChunks;
    var r0 = floorDiv(x0, st.spacing), r1 = floorDiv(x1, st.spacing);
    var s0 = floorDiv(z0, st.spacing), s1 = floorDiv(z1, st.spacing);
    for (var rx = r0; rx <= r1; rx++) {
      for (var rz = s0; rz <= s1; rz++) {
        var mixed = BigInt.asIntN(64,
          BigInt(seed) + BigInt(rx) * 341873128712n + BigInt(rz) * 132897987541n + BigInt(st.salt));
        var rnd = new JavaRandom(mixed);
        var span = st.spacing - st.sep;
        if (span <= 0) continue;
        var ox = rnd.nextInt(span);
        var oz = rnd.nextInt(span);
        var cx = rx * st.spacing + ox;
        var cz = rz * st.spacing + oz;
        if (cx < x0 || cx > x1 || cz < z0 || cz > z1) continue;
        var key = cx + ':' + cz;
        if (seen[key]) continue;
        seen[key] = 1;
        var bx = cx * 16 + 8, bz = cz * 16 + 8;
        out.push({
          id: st.id, name: st.name, color: st.color, dim: st.dim || 'overworld', approx: st.approx || 0,
          chunkX: cx, chunkZ: cz, x: bx, z: bz,
          dist: Math.round(Math.hypot(bx - centerChunkX * 16, bz - centerChunkZ * 16)),
        });
      }
    }
    return out;
  }

  /* 要塞：8 个环，第一环 3 个，往里每环加 6 个（1.19 起的公开模型）。 (Strongholds: 8 rings, 3 in the first, then 6 more per ring inward (the public model since 1.19).)
     角度与环半径用同一个 JavaRandom 流，环内位置有随机抖动。（The angle and ring radius come from the same JavaRandom stream, with jitter inside the ring.） */
  function findStrongholds(seed, centerChunkX, centerChunkZ) {
    var rnd = new JavaRandom(BigInt(seed) ^ 0n);
    var out = [];
    var count = 3;
    for (var ring = 0; ring < 8; ring++) {
      var radius = 1408 + ring * 3072; /* 环半径（方块） (Ring radius (blocks)) */
      for (var i = 0; i < count; i++) {
        var angle = rnd.nextDouble() * Math.PI * 2;
        var spread = radius * (0.35 + rnd.nextDouble() * 0.35);
        var bx = Math.round(Math.cos(angle) * spread);
        var bz = Math.round(Math.sin(angle) * spread);
        out.push({
          id: 'stronghold', name: '要塞' + (ring * 6 + i + 1 > 128 ? '' : ''),
          color: '#9fd0ff', x: bx, z: bz,
          chunkX: Math.floor(bx / 16), chunkZ: Math.floor(bz / 16),
          dist: Math.round(Math.hypot(bx - centerChunkX * 16, bz - centerChunkZ * 16)),
          ring: ring + 1,
        });
      }
      count += 6;
    }
    return out.sort(function (a, b) { return a.dist - b.dist; }).slice(0, 24);
  }

  /* ---------------- 气候噪声 ---------------- (---------------- climate noise ----------------) */
  function hash32(x, y, s) {
    var h = x * 374761393 + y * 668265263 + s * 1274126177;
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  /* 二维值噪声，输出 -1..1；period 是格子边长（方块） (2D value noise, output -1..1; period is the cell size (blocks)) */
  function noise2(x, y, period, salt) {
    var px = x / period, py = y / period;
    var x0 = Math.floor(px), y0 = Math.floor(py);
    var fx = px - x0, fy = py - y0;
    var u = fade(fx), v = fade(fy);
    var a = hash32(x0, y0, salt) * 2 - 1;
    var b = hash32(x0 + 1, y0, salt) * 2 - 1;
    var c = hash32(x0, y0 + 1, salt) * 2 - 1;
    var d = hash32(x0 + 1, y0 + 1, salt) * 2 - 1;
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  }
  /* 分形叠加（4 个八度） (Fractal stacking (4 octaves)) */
  function fbm(x, y, period, salt, oct) {
    var sum = 0, amp = 1, norm = 0, p = period;
    var n = oct || 4;
    for (var i = 0; i < n; i++) {
      sum += noise2(x, y, p, salt + i * 131) * amp;
      norm += amp;
      amp *= 0.5;
      p *= 0.5;
    }
    return sum / norm;
  }

  /* 六个气候参数，量级对齐原版（大约 -1..1） (Six climate parameters, scaled like vanilla (roughly -1..1)) */
  function climate(seed, x, z) {
    var s = Number(BigInt.asIntN(32, BigInt(seed)));
    /* 尺度对齐原版：大陆/气候的主特征 1000~3000 方块， (Scale like vanilla: the main continental/climate features span 1000-3000 blocks,)
       八度压到 3 层，边界才不会碎成一地小斑块（Octaves are capped at 3 levels so boundaries do not fragment into small patches） */
    var temp = fbm(x, z, 2600, (s ^ 0x1a2b) | 0, 3);
    var humid = fbm(x, z, 2300, (s ^ 0x3c4d) | 0, 3);
    var cont = fbm(x, z, 3200, (s ^ 0x5e6f) | 0, 3);
    var ero = fbm(x, z, 1900, (s ^ 0x7a8b) | 0, 3);
    var weird = fbm(x, z, 1200, (s ^ 0x9c0d) | 0, 2);
    /* 边界抖动：小尺度扰动，打碎等值线形成的同心环 (Boundary jitter: small-scale perturbation that breaks up concentric rings in the contours) */
    var w1 = fbm(x, z, 240, (s ^ 0x11a1) | 0, 2);
    var w2 = fbm(x, z, 260, (s ^ 0x22b2) | 0, 2);
    var w3 = fbm(x, z, 420, (s ^ 0x33c3) | 0, 2);
    var w4 = fbm(x, z, 300, (s ^ 0x44d4) | 0, 2);

    /* fbm 的输出集中在 ±0.5，拉伸到 ±1 才能把寒带/热带都摊开 (fbm output clusters around ±0.5, so stretch it to ±1 to spread cold and tropical zones apart) */
    return {
      temperature: clamp(temp * 2.4 + w1 * 0.30, -1, 1),
      humidity: clamp(humid * 2.4 + w2 * 0.30, -1, 1),
      continentalness: clamp(cont * 2.2 + w3 * 0.24, -1, 1),
      erosion: clamp(ero * 2.0 + w4 * 0.26, -1, 1),
      weirdness: clamp(weird * 1.6, -1, 1),
    };
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* 高度：大陆性决定海陆，侵蚀决定起伏 (Height: continentalness decides land and sea, erosion decides relief) */
  function heightAt(seed, x, z, dim) {
    var s32 = Number(BigInt.asIntN(32, BigInt(seed)));
    if (dim === 'nether') {
      /* 下界：整体顶棚 128、地面 32 起，起伏大但不断层 (Nether: ceiling at 128, floor from 32, strong relief without discontinuities) */
      var nh = 46 + fbm(x, z, 420, (s32 ^ 0x3311) | 0, 3) * 62 + fbm(x, z, 90, (s32 ^ 0x4422) | 0, 2) * 16;
      return Math.round(clamp(nh, 12, 122));
    }
    if (dim === 'end' || dim === 'end_outer') {
      var b = endBiomeAt(seed, x, z);
      if (b === '虚空') return 0;
      if (b === '末地主岛') return Math.round(63 + fbm(x, z, 90, (s32 ^ 0x55aa) | 0, 2) * 6);
      if (b === '末地边缘') return Math.round(60 - (Math.hypot(x, z) - 110) * 0.55);
      return Math.round(58 + fbm(x, z, 180, (s32 ^ 0x66bb) | 0, 3) * 16);
    }
    return heightFromClimate(climate(seed, x, z), x, z);
  }

  /* 已经算过 climate 的场合直接复用，省掉一半噪声开销（3D 逐格采样要用） (Reuse an already computed climate where available, halving the noise cost (needed by per-cell 3D sampling)) */
  function heightFromClimate(c, x, z) {
    var base = 62 + c.continentalness * 46;
    var relief = (1 - (c.erosion + 1) / 2) * 52;
    var rough = fbm(x, z, 96, 0x51ed, 3) * (6 + relief * 0.35);
    var h = base + rough + Math.max(0, c.weirdness) * 18 * (relief / 52);
    if (c.continentalness < -0.6) h = Math.min(h, 52 + (c.continentalness + 0.6) * 26);
    return Math.round(clamp(h, 18, 200));
  }

  /* 粗群系分类（地表）。1.19 起新增的几个单独判，判不出就是原版老群系 (Rough biome classification (surface). The ones added since 1.19 are tested separately; anything unrecognised is an older vanilla biome) */
  function biomeAt(seed, x, z) {
    return biomeFromClimate(climate(seed, x, z));
  }
  function biomeFromClimate(c) {
    if (c.continentalness < -0.6) return c.continentalness < -0.82 ? '深海' : '海洋';
    if (c.continentalness < -0.5) return '海滩 / 浅海';
    if (c.temperature < -0.5) return c.humidity > -0.1 ? '雪原 / 冰刺' : '雪山';
    /* 1.21.4 苍白之园：冷凉、中等湿、平缓林区（要抢在针叶林之前判） (1.21.4 pale garden: cool, medium humidity, gentle woodland (must be tested before taiga)) */
    if (c.temperature < -0.24 && c.temperature > -0.46 && c.humidity > 0.06 && c.humidity < 0.30 && c.erosion > -0.14) return '苍白之园';
    if (c.temperature < -0.18) return c.humidity > 0.15 ? '针叶林' : '冷原';
    if (c.humidity < -0.40 && c.temperature > 0.26) return '沙漠';
    if (c.humidity > 0.40 && c.temperature > 0.30) return '丛林';
    if (c.humidity < -0.22) return c.temperature > 0.05 ? '萨凡纳' : '荒原';
    /* 1.19 红树林沼泽：热 + 湿 + 低侵蚀 (1.19 mangrove swamp: hot + humid + low erosion) */
    if (c.temperature > 0.20 && c.humidity > 0.26 && c.erosion > 0.10) return '红树林沼泽';
    /* 1.20 樱花林：温和、中等湿、不陡 (1.20 cherry grove: temperate, medium humidity, not steep) */
    if (c.temperature > -0.06 && c.temperature < 0.28 && c.humidity > 0.18 && c.humidity < 0.38 && c.erosion < -0.26) return '樱花林';
    if (c.erosion < -0.55 && c.continentalness > 0.42) return '山地 / 尖峰';
    if (c.erosion < -0.22 && c.continentalness > 0.28) return '丘陵';
    if (c.humidity > 0.12) return '森林';
    return '平原';
  }

  /* 群系表：since 是引入该群系的版本，早于它的版本回落到 fallback (Biome table: since is the version that introduced the biome; earlier versions fall back) */
  var BIOMES = [
    { name: '深海', since: '1.19', color: '#1d3f66', water: 1 },
    { name: '海洋', since: '1.19', color: '#2a5f8a', water: 1 },
    { name: '海滩 / 浅海', since: '1.19', color: '#c9c08a' },
    { name: '雪原 / 冰刺', since: '1.19', color: '#e8f2ff', cold: 1 },
    { name: '雪山', since: '1.19', color: '#cfd8e0', cold: 1 },
    { name: '针叶林', since: '1.19', color: '#2f5d46' },
    { name: '冷原', since: '1.19', color: '#7c8a7a' },
    { name: '沙漠', since: '1.19', color: '#e0cf8a', sand: 1 },
    { name: '丛林', since: '1.19', color: '#2f7a3a' },
    { name: '萨凡纳', since: '1.19', color: '#b9a05a' },
    { name: '荒原', since: '1.19', color: '#a08a6a' },
    { name: '山地 / 尖峰', since: '1.19', color: '#8c8c8c', stone: 1 },
    { name: '丘陵', since: '1.19', color: '#6f9459' },
    { name: '森林', since: '1.19', color: '#3f7a48' },
    { name: '平原', since: '1.19', color: '#7fb463' },
    { name: '红树林沼泽', since: '1.19', color: '#3f6b4a', fallback: '丛林' },
    { name: '樱花林', since: '1.20', color: '#e8b8c8', fallback: '森林' },
    { name: '苍白之园', since: '1.21.4', color: '#9aa6a0', fallback: '森林' },
    /* 地下群系，地表看不到，只出现在群系清单里 (Underground biomes, invisible from the surface and only listed in the biome list) */
    { name: '深暗之域', since: '1.19', color: '#1b2430', cave: 1, fallback: '森林' },
    /* ---- 下界 ---- (---- nether ----) */
    { name: '下界荒地', since: '1.19', color: '#7c3a30', dim: 'nether' },
    { name: '灵魂沙峡谷', since: '1.19', color: '#5c4a34', dim: 'nether' },
    { name: '绯红森林', since: '1.19', color: '#a52b2b', dim: 'nether' },
    { name: '诡异森林', since: '1.19', color: '#1f7d6a', dim: 'nether' },
    { name: '玄武岩三角洲', since: '1.19', color: '#4d4d58', dim: 'nether' },
    /* ---- 末地 ---- (---- end ----) */
    { name: '末地主岛', since: '1.19', color: '#d8d0a8', dim: 'end' },
    { name: '末地边缘', since: '1.19', color: '#b5ad86', dim: 'end' },
    { name: '末地高地', since: '1.19', color: '#cfc79a', dim: 'end' },
    { name: '末地内陆', since: '1.19', color: '#c8bf92', dim: 'end' },
    { name: '末地荒岛', since: '1.19', color: '#b9b083', dim: 'end' },
    { name: '虚空', since: '1.19', color: '#0a0a12', dim: 'end', void: 1 },
  ];
  var BIOME_MAP = Object.create(null);
  for (var _bi = 0; _bi < BIOMES.length; _bi++) BIOME_MAP[BIOMES[_bi].name] = BIOMES[_bi];

  var BIOME_COLOR = Object.create(null);
  for (var _bc = 0; _bc < BIOMES.length; _bc++) BIOME_COLOR[BIOMES[_bc].name] = BIOMES[_bc].color;

  /* ---- 下界群系（5 种，用两层噪声切） ---- (---- nether biomes (5, split by two layers of noise) ----) */
  function netherBiomeAt(seed, x, z) {
    var s = Number(BigInt.asIntN(32, BigInt(seed)));
    var t = fbm(x, z, 900, (s ^ 0x7711) | 0, 3);
    var h = fbm(x, z, 720, (s ^ 0x8822) | 0, 3);
    if (h < -0.34) return '灵魂沙峡谷';
    if (t > 0.10 && h > -0.05) return '绯红森林';
    if (t < -0.10 && h > -0.05) return '诡异森林';
    if (h < -0.10) return '玄武岩三角洲';
    return '下界荒地';
  }

  /* ---- 末地群系：主岛 + 1000 格以外的外岛带，之间是虚空 ---- (---- end biomes: main island plus an outer island band beyond 1000 blocks, void in between ----) */
  function endBiomeAt(seed, x, z) {
    var s = Number(BigInt.asIntN(32, BigInt(seed)));
    var r = Math.hypot(x, z);
    if (r < 110) return '末地主岛';
    if (r < 152) return '末地边缘';
    if (r < 940) return '虚空';
    /* 外岛：用低频噪声切出一块一块的岛，岛之间留缝 (Outer islands: low-frequency noise cuts separate islands with gaps between them) */
    var band = fbm(x, z, 520, (s ^ 0x99aa) | 0, 3);
    if (band < -0.06) return '虚空';
    var q = fbm(x, z, 640, (s ^ 0xaabb) | 0, 2);
    if (q > 0.16) return '末地高地';
    if (q > -0.12) return '末地内陆';
    return '末地荒岛';
  }

  /* 按版本取群系：该版本还没这个群系就回落到老群系 (Pick the biome by version: if that version lacks it, fall back to the older biome) */
  function biomeFor(seed, x, z, version, dim) {
    if (dim === 'nether') return netherBiomeAt(seed, x, z);
    if (dim === 'end' || dim === 'end_outer') return endBiomeAt(seed, x, z);
    var b = biomeAt(seed, x, z);
    if (!version) return b;
    var info = BIOME_MAP[b];
    if (!info) return b;
    if (verCmp(version, info.since) >= 0) return b;
    return info.fallback || b;
  }

  /* 一次算出高度 + 群系：3D 逐格采样用的合并入口，比 heightAt + biomeFor 少算一遍气候 (Height and biome in one pass: the combined entry used by per-cell 3D sampling, saving one climate pass over heightAt + biomeFor) */
  function columnAt(seed, x, z, version, dim) {
    if (dim === 'nether' || dim === 'end' || dim === 'end_outer') {
      return { h: heightAt(seed, x, z, dim), b: biomeFor(seed, x, z, version, dim) };
    }
    var c = climate(seed, x, z);
    var b = biomeFromClimate(c);
    if (version) {
      var info = BIOME_MAP[b];
      if (info && verCmp(version, info.since) < 0) b = info.fallback || b;
    }
    return { h: heightFromClimate(c, x, z), b: b };
  }

  /* 某个版本存在的地表群系（含地下群系，标注出来） (Surface biomes present in a version (including underground biomes, marked as such)) */
  function biomesFor(version, dim) {
    var d = dim === 'end_outer' ? 'end' : (dim || 'overworld');
    return BIOMES.filter(function (b) {
      return verCmp(version || '1.19', b.since) >= 0 && (b.dim || 'overworld') === d;
    });
  }

  /* ---------------- 对外 ---------------- (---------------- public API ----------------) */
  var api = {
    JavaRandom: JavaRandom,
    normalizeSeed: normalizeSeed,
    STRUCTS: STRUCTS,
    structsFor: structsFor,
    verCmp: verCmp,
    potentialChunk: potentialChunk,
    findStruct: findStruct,
    findStrongholds: findStrongholds,
    climate: climate,
    heightAt: heightAt,
    biomeAt: biomeAt,
    biomeFor: biomeFor,
    columnAt: columnAt,
    netherBiomeAt: netherBiomeAt,
    endBiomeAt: endBiomeAt,
    BIOMES: BIOMES,
    biomesFor: biomesFor,
    structDim: structDim,
    inDim: inDim,
    BIOME_COLOR: BIOME_COLOR,

    /* 一次查完：返回结构列表（按距离） (Query in one call: returns the structure list (by distance)) */
    locate: function (seed, opts) {
      var o = opts || {};
      var edition = o.edition || 'java';
      var version = o.version || '1.21';
      var ccx = o.centerChunkX || 0, ccz = o.centerChunkZ || 0;
      var radius = o.radiusChunks || 32;
      var only = o.only || null;
      var dim = o.dim || 'overworld';
      var list = [];
      var seeds = edition === 'java' ? seed.java : BigInt(seed.bedrock);
      structsFor(version, dim).forEach(function (st) {
        if (only && only.indexOf(st.id) < 0) return;
        var got = findStruct(seeds, st, ccx, ccz, radius);
        for (var i = 0; i < got.length; i++) list.push(got[i]);
      });
      /* 末地城只在外岛的岛上，落在虚空的丢掉 (End cities only sit on outer islands; ones landing in the void are dropped) */
      if (dim === 'end_outer') {
        list = list.filter(function (it) {
          return biomeFor(seeds, it.x, it.z, version, dim) !== '虚空';
        });
      }
      /* 要塞只在主世界 (Strongholds exist only in the overworld) */
      if (dim === 'overworld' && (!only || only.indexOf('stronghold') >= 0)) {
        var sh = findStrongholds(seeds, ccx, ccz).slice(0, 3);
        for (var j = 0; j < sh.length; j++) list.push(sh[j]);
      }
      list.sort(function (a, b) { return a.dist - b.dist; });
      return list;
    },
  };

  global.SeedCore = api;
})(window);