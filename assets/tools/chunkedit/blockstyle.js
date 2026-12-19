/* 方块外表的「语法推导」引擎 (The "syntax inference" engine for block appearance)
 *
 * 目标：不维护任何一种「方块清单」，也不为某个方块单独写代码。（* Goal: maintain no block list at all and write no per-block code.）
 *
 * 做法分四步：（* Four steps:）
 *   1. 把 minecraft:xxx_yyy_zzz 按 _ 拆成词素（token）。（* 1. split minecraft:xxx_yyy_zzz into tokens at _.）
 *   2. 每类词素在词库里查一次：材质词（stone / copper / wool …）给基色和纹理族，（* 2. look each token up in the lexicon: material words (stone / copper / wool ...) give the base colour and texture family,）
 *      修饰词（polished / cracked / waxed …）改亮度和质感，颜色词（red / light_blue …）（* modifiers (polished / cracked / waxed ...) change brightness and finish, colour words (red / light_blue ...)）
 *      改色相，形状词（slab / stairs / fence …）不影响外表，直接忽略。（* change hue, and shape words (slab / stairs / fence ...) do not affect appearance and are ignored.）
 *   3. 组合出「基色 + 纹理族 + 若干参数」，交给通用绘制器逐像素画 16×16。（* 3. combine "base colour + texture family + parameters" and hand it to the generic painter to draw 16x16 pixel by pixel.）
 *   4. 一个词都没命中的名字，用名字哈希算出一个固定的色相兜底 —— 保证任何方块都有（* 4. a name matching nothing falls back to a fixed hue derived from a hash of the name -- guaranteeing every block has）
 *      自己的颜色，永远不会出现黑块或空白格。（* its own colour and never a black square or empty cell.）
 *
 * 所以版本更新加新方块时：新名字大多由老词素拼成（waxed_oxidized_cut_copper_grate），（* So when an update adds blocks: most new names are built from old tokens (waxed_oxidized_cut_copper_grate),）
 * 自动命中；真出现全新词素也只是走兜底，照样有颜色有花纹，不会「渲染不出来」。（* matching automatically; a genuinely new token just takes the fallback and still gets colour and pattern, never "fails to render".）
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.MCBE = root.MCBE || {}).BlockStyle = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TILE = 16;

  /* ---------------- 词库 ---------------- (---------------- lexicon ----------------) */

  /* 材质词：基色 + 纹理族。这是「材质词汇表」，不是方块清单 —— (Material words: base colour plus texture family. This is a material vocabulary, not a block list --)
   * 任何由这些词拼出来的方块名都能算出来，包括还没发布的。（* any block name assembled from these words can be computed, including unreleased ones.） */
  const MATERIAL = {
    /* 岩石类 (Rock) */
    stone: [[128, 128, 132], 'grain'], cobblestone: [[120, 120, 124], 'grain'],
    cobbled: [[118, 118, 122], 'grain'], deepslate: [[78, 78, 84], 'grain'],
    tuff: [[106, 104, 96], 'grain'], blackstone: [[48, 42, 48], 'grain'],
    basalt: [[84, 84, 90], 'grain'], granite: [[154, 110, 92], 'grain'],
    andesite: [[132, 132, 136], 'grain'], diorite: [[198, 198, 200], 'grain'],
    calcite: [[224, 222, 214], 'grain'], dripstone: [[146, 116, 98], 'grain'],
    bedrock: [[64, 64, 68], 'grain'], obsidian: [[34, 26, 52], 'glass'],
    netherrack: [[116, 46, 46], 'grain'], end_stone: [[220, 222, 168], 'grain'],
    purpur: [[168, 120, 168], 'grain'], prismarine: [[96, 150, 140], 'grain'],
    mud: [[84, 68, 58], 'grain'], packed_mud: [[96, 78, 66], 'grain'],
    clay: [[160, 166, 178], 'grain'], soul_soil: [[74, 58, 48], 'grain'],
    soul_sand: [[92, 74, 62], 'grain'], magma: [[92, 50, 30], 'lava'],
    /* 土与地表 (Soil and ground) */
    dirt: [[124, 88, 58], 'grain'], grass: [[110, 158, 70], 'cover'],
    podzol: [[104, 74, 44], 'cover'], mycelium: [[140, 124, 140], 'cover'],
    farmland: [[110, 78, 52], 'grain'], path: [[156, 130, 88], 'grain'],
    sand: [[218, 206, 154], 'grain'], gravel: [[138, 130, 126], 'grain'],
    snow: [[238, 244, 250], 'grain'], ice: [[164, 202, 240], 'glass'],
    /* 木材 (Wood) */
    __drop_plank: [[172, 134, 84], 'plank'], planks: [[172, 134, 84], 'plank'],
    __drop_log: [[110, 84, 52], 'log'], wood: [[112, 86, 54], 'log'],
    __drop_hyphae: [[112, 86, 54], 'log'], stem: [[112, 86, 54], 'log'],
    oak: [[168, 130, 82], 'plank'], spruce: [[112, 84, 52], 'plank'],
    birch: [[206, 190, 150], 'plank'], jungle: [[160, 120, 80], 'plank'],
    acacia: [[186, 110, 64], 'plank'], dark_oak: [[76, 56, 34], 'plank'],
    mangrove: [[116, 72, 62], 'plank'], cherry: [[224, 168, 170], 'plank'],
    bamboo: [[198, 188, 110], 'plank'], crimson: [[110, 60, 80], 'plank'],
    warped: [[60, 120, 120], 'plank'], pale_oak: [[228, 224, 216], 'plank'],
    __drop_leaves: [[70, 122, 52], 'foliage'], azalea: [[88, 126, 62], 'foliage'],
    /* 金属与矿物 (Metals and minerals) */
    iron: [[214, 214, 216], 'metal'], gold: [[246, 208, 74], 'metal'],
    copper: [[200, 120, 90], 'metal'], netherite: [[64, 58, 60], 'metal'],
    lodestone: [[146, 146, 150], 'metal'], anvil: [[70, 70, 76], 'metal'],
    chain: [[112, 112, 118], 'metal'], lantern: [[120, 104, 76], 'metal'],
    coal: [[40, 40, 44], 'gem'], redstone: [[188, 44, 44], 'gem'],
    lapis: [[46, 84, 190], 'gem'], diamond: [[110, 226, 226], 'gem'],
    emerald: [[56, 196, 96], 'gem'], quartz: [[232, 228, 220], 'gem'],
    amethyst: [[150, 110, 190], 'crystal'], resin: [[228, 150, 50], 'organic'],
    debris: [[92, 60, 48], 'grain'], ancient_debris: [[92, 60, 48], 'grain'],
    /* 流体与光 (Fluids and light) */
    water: [[56, 108, 196], 'fluid'], lava: [[226, 116, 34], 'lava'],
    glowstone: [[232, 202, 118], 'glow'], shroomlight: [[230, 150, 90], 'glow'],
    froglight: [[204, 190, 150], 'glow'], sea_lantern: [[190, 220, 214], 'glow'],
    /* 布料与染色 (Cloth and dyes) */
    __drop_wool: [[206, 206, 206], 'fabric'], carpet: [[206, 206, 206], 'fabric'],
    __drop_concrete: [[184, 184, 184], 'fabric'], powder: [[188, 188, 188], 'grain'],
    __drop_terracotta: [[150, 104, 78], 'fabric'], wool_: [[206, 206, 206], 'fabric'],
    /* 砖石 (Masonry) */
    __x1: [[162, 92, 74], 'brick'], bricks: [[162, 92, 74], 'brick'],
    __x3: [[128, 128, 132], 'brick'], tiles: [[128, 128, 132], 'brick'],
    /* 生物质与植物 (Biomass and plants) */
    sculk: [[30, 48, 58], 'sculk'], moss: [[96, 128, 72], 'foliage'],
    vine: [[76, 116, 54], 'foliage'], mushroom: [[160, 120, 116], 'organic'],
    fungus: [[120, 90, 100], 'organic'], coral: [[210, 120, 130], 'organic'],
    sponge: [[196, 196, 120], 'fabric'], honey: [[224, 160, 40], 'organic'],
    slime: [[120, 180, 110], 'glass'], honeycomb: [[206, 156, 60], 'fabric'],
    /* 功能方块 (Functional blocks) */
    __drop_glass: [[186, 214, 228], 'glass'], tinted: [[44, 44, 50], 'glass'],
    chest: [[124, 96, 60], 'plank'], barrel: [[130, 102, 66], 'plank'],
    furnace: [[124, 124, 128], 'grain'], table: [[150, 110, 68], 'plank'],
    bookshelf: [[150, 118, 74], 'plank'], crafter: [[150, 120, 80], 'plank'],
    target: [[208, 196, 168], 'fabric'], note: [[120, 96, 64], 'plank'],
    jukebox: [[124, 96, 64], 'plank'], beacon: [[120, 200, 200], 'glass'],
    /* 空与特殊 (Air and special) */
    air: null, cave_air: null, void_air: null,
  };

  /* 颜色词：直接给色相（用于 wool / concrete / stained_glass / 蜡烛 / 床 等） (Colour words: give the hue directly (used for wool / concrete / stained_glass / candles / beds and so on)) */
  const COLOR = {
    white: [232, 232, 232], orange: [226, 138, 44], magenta: [196, 92, 196],
    light_blue: [96, 172, 216], yellow: [224, 200, 60], lime: [126, 196, 60],
    pink: [230, 156, 180], gray: [110, 110, 112], light_gray: [166, 166, 166],
    cyan: [56, 152, 164], purple: [126, 66, 190], blue: [60, 70, 180],
    brown: [126, 88, 56], green: [86, 130, 56], red: [176, 56, 48],
    black: [40, 40, 42],
  };

  /* 修饰词：对亮度、饱和度、纹理做微调 (Modifiers: fine-tune brightness, saturation and texture) */
  const MODIFIER = {
    polished: { light: 1.12, smooth: true }, smooth: { light: 1.08, smooth: true },
    chiseled: { light: 1.04, groove: true }, cut: { light: 1.06, smooth: true },
    cracked: { light: 0.88, crack: true }, mossy: { light: 0.96, moss: true },
    waxed: { light: 1.02, sat: 1.1 }, exposed: { light: 1.0, patina: 0.25 },
    weathered: { light: 0.98, patina: 0.5 }, oxidized: { light: 0.96, patina: 0.85 },
    infested: { light: 0.94 }, wet: { light: 0.86 }, dry: { light: 1.1 },
    /* 形状词：不影响表面，列出来只是为了显式忽略 (Shape words: they do not affect the surface and are listed only to be ignored explicitly) */
    slab: 0, stairs: 0, wall: 0, fence: 0, gate: 0, door: 0, trapdoor: 0,
    button: 0, pressure: 0, plate: 0, pane: 0, bars: 0, sign: 0, rod: 0,
    block: 0, ore: 0, deepslate_: 0, waxed_: 0, double: 0, top: 0, bottom: 0,
    corner: 0, inner: 0, outer: 0, head: 0, potted: 0, lit: 0, unlit: 0,
    powered: 0, open: 0, closed: 0, attached: 0, hanging: 0, standing: 0,
  };

  /* ---------------- 工具 ---------------- (---------------- tools ----------------) */

  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function rng(seed) {
    let s = seed >>> 0 || 1;
    return function () { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }

  const clamp = (v) => v < 0 ? 0 : (v > 255 ? 255 : Math.round(v));
  const mul = (c, k) => [clamp(c[0] * k), clamp(c[1] * k), clamp(c[2] * k)];
  function mix(a, b, t) {
    return [clamp(a[0] + (b[0] - a[0]) * t), clamp(a[1] + (b[1] - a[1]) * t), clamp(a[2] + (b[2] - a[2]) * t)];
  }

  /* 名字哈希 → 一个「看起来像方块」的颜色：低饱和、中等明度 (Name hash -> a colour that "looks like a block": low saturation, medium lightness) */
  function hashColor(key) {
    const h = hash(key);
    const hue = (h % 360) / 360;
    const sat = 0.18 + ((h >>> 9) % 22) / 100;      /* 18% ~ 40% */
    const lum = 0.42 + ((h >>> 17) % 24) / 100;     /* 42% ~ 66% */
    /* HSL → RGB */
    const q = lum < 0.5 ? lum * (1 + sat) : lum + sat - lum * sat;
    const p = 2 * lum - q;
    const hue2rgb = (t) => {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return [clamp(hue2rgb(hue + 1 / 3) * 255), clamp(hue2rgb(hue) * 255), clamp(hue2rgb(hue - 1 / 3) * 255)];
  }

  /* ---------------- 解析：名字 → 外观描述 ---------------- (---------------- parse: name -> appearance description ----------------) */

  function resolve(name) {
    const id = String(name || '').replace(/^minecraft:/, '').toLowerCase();
    if (!id) return null;
    /* air 及各种空气变体：不画 (air and its variants: not drawn) */
    if (/(^|_)(air|void)$/.test(id) || id === 'air') return null;

    const tokens = id.split('_');
    let base = null, family = null;
    const mods = [];
    let colorKey = null, colorVal = null;

    /* 先扫一遍颜色词，颜色词可能由两个词组成（light_blue） (Scan for colour words first; a colour word may consist of two tokens (light_blue)) */
    for (let i = 0; i < tokens.length; i++) {
      const two = tokens[i] + '_' + (tokens[i + 1] || '');
      if (COLOR[two] && !colorVal) { colorVal = COLOR[two]; colorKey = two; i++; continue; }
      if (COLOR[tokens[i]] && !colorVal) { colorVal = COLOR[tokens[i]]; colorKey = tokens[i]; }
    }

    /* 再找材质词：取最长命中，避免 stone 抢先于 stonecutter 之类 (Then find material words: longest match, so stone does not win over stonecutter and the like) */
    let bestLen = 0;
    for (let i = 0; i < tokens.length; i++) {
      for (let n = Math.min(3, tokens.length - i); n >= 1; n--) {
        const key = tokens.slice(i, i + n).join('_');
        if (MATERIAL[key] === null) return null;          /* 明确的无外观方块 (Explicitly invisible blocks) */
        if (MATERIAL[key] && n >= bestLen) {
          bestLen = n;
          base = MATERIAL[key][0];
          family = MATERIAL[key][1];
        }
      }
    }

    for (const t of tokens) {
      const m = MODIFIER[t];
      if (m && typeof m === 'object') mods.push(m);
    }

    /* 名字里带 ore 但不是「某某矿」——例如 copper_ore，材质词已给铜，纹理族换成矿点 (Names containing ore but not "some ore" -- for example copper_ore, where the material word already gives copper and the texture family becomes ore specks) */
    if (tokens.indexOf('ore') >= 0) family = 'ore';

    let rgb, fam;
    if (base && colorVal) {
      /* 有材质也有颜色（red_wool / lime_concrete / blue_ice）：保留材质的明度，换色相 (Has both material and colour (red_wool / lime_concrete / blue_ice): keep the material's lightness, change the hue) */
      const lum = (base[0] * 0.299 + base[1] * 0.587 + base[2] * 0.114) / 255;
      rgb = mul(colorVal, 0.62 + lum * 0.55);
      fam = family;
    } else if (base) {
      rgb = base.slice(); fam = family;
    } else if (colorVal) {
      /* 只有颜色没有材质（少见）：当织物处理 (Colour but no material (rare): treat as fabric) */
      rgb = colorVal.slice(); fam = 'fabric';
    } else {
      /* 完全没命中：哈希兜底，但仍会走通用花纹 (Nothing matched: hash fallback, which still gets the generic pattern) */
      rgb = hashColor(id); fam = 'grain';
    }

    /* 修饰词叠加 (Stack the modifiers) */
    let light = 1, sat = 1, smooth = false, groove = false, crack = false, moss = false, patina = 0;
    for (const m of mods) {
      if (m.light) light *= m.light;
      if (m.sat) sat *= m.sat;
      if (m.smooth) smooth = true;
      if (m.groove) groove = true;
      if (m.crack) crack = true;
      if (m.moss) moss = true;
      if (m.patina) patina = Math.max(patina, m.patina);
    }
    rgb = mul(rgb, light);
    if (sat !== 1) {
      const g = (rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114);
      rgb = [clamp(g + (rgb[0] - g) * sat), clamp(g + (rgb[1] - g) * sat), clamp(g + (rgb[2] - g) * sat)];
    }
    /* 铜的氧化：往青绿方向偏 (Copper oxidation: drift towards verdigris) */
    if (patina) rgb = mix(rgb, [96, 172, 150], patina * 0.75);

    /* 一些「同族不同项」的微调，靠名字哈希，保证同名稳定、不同名可区分 (Small tweaks for "same family, different item", driven by the name hash so the same name is stable and different names stay distinguishable) */
    const jitter = ((hash(id) >>> 5) % 14) - 7;
    rgb = [clamp(rgb[0] + jitter), clamp(rgb[1] + jitter), clamp(rgb[2] + jitter)];

    return { id: id, base: rgb, family: fam, smooth: smooth, groove: groove, crack: crack, moss: moss, colorKey: colorKey, tokens: tokens };
  }

  /* ---------------- 通用绘制：按纹理族上色 ---------------- (---------------- generic drawing: colour by texture family ----------------) */

  function paint(px, tileX, tileY, name, face) {
    const st = resolve(name);
    if (!st) return false;
    const W = 256;                      /* 图集宽 = 16 格 × 16 像素 (Atlas width = 16 cells x 16 pixels) */
    const ox = tileX * TILE, oy = tileY * TILE;
    const r = rng(hash(st.id + '|' + face));
    const top = face === 2, bottom = face === 3;

    /* 地表方块（草/菌丝/灰化土）：顶面是植被色，侧面顶部压一层植被，其余是土 (Ground blocks (grass / mycelium / podzol): vegetation colour on top, a vegetation layer at the top of the sides, soil below) */
    if (st.family === 'cover') {
      const soil = [124, 88, 58];
      const cover = st.base;
      for (let y = 0; y < TILE; y++) {
        for (let x = 0; x < TILE; x++) {
          let c;
          if (top) c = mul(cover, 0.94 + r() * 0.12);
          else if (y < 4) c = mul(cover, 0.92 + r() * 0.14);
          else c = mul(soil, 0.92 + r() * 0.16);
          put(px, W, ox + x, oy + y, c);
        }
      }
      return true;
    }

    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        const n = r();
        let c = st.base;
        switch (st.family) {
          case 'grain':                                   /* 石、土、沙：散点 (Stone, dirt, sand: scattered specks) */
            c = mul(c, n > 0.86 ? 0.9 : (n < 0.12 ? 1.09 : 1));
            break;
          case 'brick': {                                 /* 砖缝：每 4 行一道缝，隔行错位 (Brick courses: a seam every 4 rows, offset on alternate rows) */
            const row = y >> 2;
            const mortar = (y & 3) === 0 || ((x + (row & 1) * 4) & 7) === 0;
            c = mul(c, mortar ? 1.16 : 0.94 + n * 0.1);
            break;
          }
          case 'plank': {                                 /* 木板：每 5 行一道缝 (Planks: a seam every 5 rows) */
            c = mul(c, (y % 5 === 0) ? 0.76 : 0.96 + n * 0.08);
            break;
          }
          case 'log': {                                   /* 原木：顶面年轮，侧面竖纹 (Logs: growth rings on top, vertical grain on the sides) */
            if (top || bottom) {
              const d = Math.hypot(x - 7.5, y - 7.5);
              c = mul(c, (d % 3) < 1.2 ? 1.14 : 0.94);
            } else {
              c = mul(c, (x % 4 === 0) ? 1.16 : 0.9 + n * 0.14);
            }
            break;
          }
          case 'foliage':                                 /* 叶、苔：碎点 (Leaves, moss: specks) */
            c = mul(c, n > 0.7 ? 0.8 : (n < 0.16 ? 1.18 : 1));
            break;
          case 'ore': {                                   /* 矿：石底 + 成撮的矿点 (Ore: stone base plus clusters of ore specks) */
            const d = Math.hypot(x - 7.5, y - 7.5);
            const speck = Math.sin(x * 1.7 + y * 2.3) * Math.cos(x * 0.9 - y * 1.3);
            c = speck > 0.55 ? st.base : mul([104, 104, 108], 0.92 + n * 0.14);
            if (d > 7.6) c = mul(c, 0.96);
            break;
          }
          case 'gem':                                     /* 宝石块：块状亮面 (Gem blocks: bright faceted faces) */
            c = mul(c, ((x + y) & 3) === 0 ? 1.18 : 0.92 + n * 0.1);
            break;
          case 'crystal':                                 /* 紫水晶：棱柱 (Amethyst: prisms) */
            c = mul(c, (x % 5 < 2) ? 1.16 : 0.9 + n * 0.12);
            break;
          case 'metal':                                   /* 金属：细横纹 + 高光 (Metal: fine horizontal lines plus highlights) */
            c = mul(c, (y % 4 === 0) ? 1.1 : 0.96 + n * 0.06);
            break;
          case 'fabric':                                  /* 织物：细密十字织纹 (Fabric: fine cross weave) */
            c = mul(c, ((x + y) & 1) ? 0.97 : 1.03);
            break;
          case 'glass':                                   /* 玻璃：亮边框 (Glass: bright border) */
            c = mul(c, (x === 0 || y === 0 || x === 15 || y === 15) ? 1.16 : 0.98);
            break;
          case 'fluid':                                   /* 水：波纹 (Water: ripples) */
            c = mul(c, 0.92 + 0.1 * Math.sin((x + y) * 0.8) + n * 0.05);
            break;
          case 'lava':                                    /* 岩浆：亮斑 (Lava: bright patches) */
            c = mul(c, 0.88 + 0.26 * Math.abs(Math.sin(x * 0.9 + y * 0.6)) + n * 0.06);
            break;
          case 'glow':                                    /* 发光方块：中心更亮 (Glowing blocks: brighter centre) */
            c = mul(c, 0.94 + 0.16 * (1 - Math.hypot(x - 7.5, y - 7.5) / 11) + n * 0.05);
            break;
          case 'sculk':                                   /* 幽匿：暗底 + 青蓝脉络 (Sculk: dark base with cyan veins) */
            c = (Math.abs(Math.sin(x * 1.1 + y * 1.7)) > 0.82) ? mix(c, [90, 190, 180], 0.55) : mul(c, 0.94 + n * 0.12);
            break;
          case 'organic':                                 /* 菌、珊瑚：斑点 (Fungi, coral: spots) */
            c = mul(c, n > 0.78 ? 1.2 : (n < 0.2 ? 0.86 : 1));
            break;
          default:
            c = mul(c, 0.94 + n * 0.12);
        }
        if (st.smooth) c = mul(c, 1 - ((n - 0.5) * 0.06));
        if (st.groove) c = (y === 7 || (x === 7 && y > 7)) ? mul(c, 0.78) : c;
        if (st.crack) c = ((x * 7 + y * 13) % 23 === 0) ? mul(c, 0.72) : c;
        if (st.moss) c = (n > 0.88) ? mix(c, [96, 128, 72], 0.55) : c;
        put(px, W, ox + x, oy + y, c);
      }
    }
    return true;
  }

  function put(px, W, x, y, c) {
    const o = (y * W + x) * 4;
    px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255;
  }

  /* 露在外面的调试接口：批量检查一组名字是否都能出图 (Debug interface left exposed: batch-check that a list of names all produce an image) */
  function audit(names) {
    const px = new Uint8Array(256 * 256 * 4);
    const out = [];
    names.forEach(function (name, i) {
      const tx = i % 16, ty = Math.floor(i / 16) % 16;
      if (i >= 256) return;
      const ok = paint(px, tx, ty, name, 0);
      out.push({ name: name, ok: ok, style: ok ? resolve(name) : null });
    });
    return { pixels: px, rows: out };
  }

  return { resolve: resolve, paint: paint, audit: audit, hashColor: hashColor, TILE: TILE, MATERIAL: MATERIAL, COLOR: COLOR };
});