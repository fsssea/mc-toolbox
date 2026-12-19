/* 从「材质包 / 资源包」里直接读真实贴图 (Read real textures straight from a "resource pack / pack")
 *
 * 不再按方块名猜颜色，而是走官方数据结构：（* No more guessing colours from block names; instead follow the official data structures:）
 *   1. blocks.json          —— 方块 ID → 用哪张图（可按 up / down / side 分面）（* 1. blocks.json          -- block ID -> which image (optionally per face via up / down / side)）
 *   2. terrain_texture.json —— 贴图名字 → textures/blocks/xxx.png 的实际路径（* 2. terrain_texture.json -- texture name -> the actual path textures/blocks/xxx.png）
 *   3. 真的把 png 解出来（交给浏览器原生 createImageBitmap），拼进一张图集（* 3. actually decode the png (via the browser's native createImageBitmap) and stitch it into one atlas）
 *
 * 资源包可能是三种形态，这里都收：（* A resource pack may come in three forms, all accepted here:）
 *   · .zip / .mcpack / .mcaddon —— 普通压缩包（* · .zip / .mcpack / .mcaddon -- ordinary archives）
 *   · .brarchive               —— Mojang 的二进制封装（贴图被裹在里面防止扒图）（* · .brarchive               -- Mojang's binary container (textures wrapped to prevent ripping)）
 *   · a container of __brarchive/*.brarchive —— PackOptimizer 优化过的包 (.brarchive files inside the archive -- packs optimised by PackOptimizer)
 *
 * 支持多个包叠加：数组里越靠后的优先级越高（材质包 > 附加包 > 基础包），（* Multiple packs stack: later in the array wins (resource pack > add-on > base pack),）
 * 同一个方块先看高优先级的包有没有贴图，没有再往下找。（* and for a block the higher-priority pack is checked first, then the next one down.）
 *
 * 内存：只有当前视野用到的方块才会被解码，图集固定 16×16 格（512×512，约 1 MB），（* Memory: only blocks used by the current view are decoded, and the atlas is a fixed 16x16 cells (512x512, about 1 MB),）
 * 不会把整个资源包几百张图全塞进显存。（* so hundreds of pack images are never all pushed into video memory.）
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.MCBE = root.MCBE || {}).ResPack = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const CELL = 32;          /* 图集每格 32 像素（贴图多为 16，放大 2 倍最近邻） (32 pixels per atlas cell (textures are mostly 16, upscaled 2x nearest-neighbour)) */
  const GRID = 16;          /* 16×16 格 → 512×512 (16x16 cells -> 512x512) */
  const MAX_TILES = GRID * GRID;

  function dec(bytes) { return new TextDecoder('utf-8').decode(bytes); }

  /* 贴图文件名里表示「哪一面」的后缀 (Suffixes in texture file names that indicate "which face") */
  const FACE_SUF = /_(top|bottom|side|front|back|end|up|down|all|north|south|east|west)$/i;
  function baseName(p) { return String(p).slice(String(p).lastIndexOf('/') + 1).replace(/\.(png|tga)$/i, '').toLowerCase(); }

  /* 原版里「方块 ID ≠ 贴图文件名」的那批，直接列出来： (The set where "block ID != texture file name" in vanilla, listed directly:)
     新版原版包有的把 stone 命名成 stone，有的老包叫 stone_block；（Some newer vanilla packs name stone "stone" while older packs use stone_block;）
     grass_block 的贴图一直叫 grass_top / grass_side / grass_bottom。（grass_block's textures are always grass_top / grass_side / grass_bottom.） */
  const SPECIAL = {
    grass_block: ['grass', 'grass_block'],
    grass: ['grass_top', 'grass'],
    short_grass: ['grass', 'tallgrass', 'double_plant_grass'],
    tall_grass: ['tallgrass', 'grass'],
    fern: ['fern', 'tallgrass'],
    large_fern: ['large_fern', 'fern'],
    sugar_cane: ['reeds', 'sugar_cane'],
    cobweb: ['web', 'cobweb'],
    melon: ['melon_side', 'melon'],
    melon_block: ['melon_side', 'melon'],
    pumpkin: ['pumpkin_side', 'pumpkin_top'],
    carved_pumpkin: ['pumpkin_face', 'pumpkin_side', 'pumpkin_top'],
    jack_o_lantern: ['pumpkin_jack', 'pumpkin_face', 'pumpkin_side'],
    pumpkin_lantern: ['pumpkin_jack', 'pumpkin_face'],
    water: ['water_still', 'water_flow', 'water'],
    flowing_water: ['water_flow', 'water_still', 'water'],
    lava: ['lava_still', 'lava_flow', 'lava'],
    flowing_lava: ['lava_flow', 'lava_still', 'lava'],
    wheat: ['wheat_stage_7', 'wheat'],
    carrots: ['carrots_stage_3', 'carrots'],
    potatoes: ['potatoes_stage_3', 'potatoes'],
    beetroots: ['beetroots_stage_3', 'beetroots'],
    nether_wart: ['nether_wart_stage_2', 'nether_wart'],
    snow_layer: ['snow', 'snow_layer'],
    snow_block: ['snow', 'snow_block'],
    grass_path: ['dirt_path_top', 'grass_path_top', 'dirt_path'],
    dirt_path: ['dirt_path_top', 'grass_path_top', 'dirt_path'],
    farmland: ['farmland_wet', 'farmland'],
    lit_furnace: ['furnace_front_on', 'furnace_front_off'],
    furnace: ['furnace_front_off', 'furnace_front'],
    redstone_lamp: ['redstone_lamp_on', 'redstone_lamp_off'],
    stone_slab: ['stone', 'stone_slab_side'],
    beetroot: ['beetroots_stage_3', 'beetroots'],
    beets: ['beetroots_stage_3', 'beetroots'],
    poppy: ['poppy', 'flower_poppy', 'rose'],
    wooden_slab: ['planks_oak', 'wooden_slab_side'],
  };

  function nameCandidates(id) {
    const out = [];
    const push = function (x) { if (x && out.indexOf(x) < 0) out.push(x); };
    (SPECIAL[id] || []).forEach(push);
    push(id);
    push(id + '_top'); push(id + '_side'); push(id + '_bottom');
    /* 老命名：oak_planks → planks_oak，oak_log → log_oak (Old naming: oak_planks -> planks_oak, oak_log -> log_oak) */
    const m = /^(oak|spruce|birch|jungle|acacia|dark_oak|bamboo|cherry|mangrove|crimson|warped|pale_oak)_(planks|log|wood|leaves|sapling)$/.exec(id);
    if (m) {
      push(m[2] + '_' + m[1]); push(m[2] + '_' + m[1] + '_top');
      /* 1.26 起带灵动视效的版本把树叶分成不透明/半透明两套：leaves_oak_opaque (Since 1.26, Vibrant Visuals builds split leaves into opaque/translucent sets: leaves_oak_opaque) */
      push(m[2] + '_' + m[1] + '_opaque');
    }
    /* 通用兜底：有些方块的新版贴图后缀是 _opaque / _carried (Generic fallback: some blocks' newer textures end in _opaque / _carried) */
    push(id + '_opaque');
    /* 去后缀：stone_bricks → stone_brick，polished_andesite → andesite (Strip the suffix: stone_bricks -> stone_brick, polished_andesite -> andesite) */
    push(id.replace(/s$/, ''));
    push(id.replace(/^polished_/, ''));
    push(id.replace(/_block$/, ''));
    return out;
  }

  /* 文件表里的一项可能直接是字节，也可能是 {lazy:()=>Promise<Uint8Array>} (A file-table entry may be bytes directly or {lazy:()=>Promise<Uint8Array>})
   * （桌面端从硬盘按需读，避免把整个资源包一次性塞进内存）（* (desktop reads from disk on demand instead of loading a whole resource pack into memory at once)） */
  async function readEntry(files, name) {
    const v = files.get(name);
    if (!v) return null;
    if (v instanceof Uint8Array) return v;
    if (v.lazy) return await v.lazy();
    return null;
  }

  /* ---------------- 打开一个包（自动识别 zip / brarchive） ---------------- (---------------- open a pack (auto-detect zip / brarchive) ----------------) */

  async function open(bytes, name) {
    const Zip = root.MCBE && root.MCBE.Zip;
    const Br = root.MCBE && root.MCBE.BrArchive;
    if (!Zip || !Br) throw new Error('缺少解包模块');

    let files;
    let kind = 'zip';
    const noted = { archives: 0, entries: 0, failed: 0 };

    if (Br.hasMagic(bytes)) {
      /* 直接就是一个 .brarchive (It is a .brarchive on its own) */
      const res = Br.read(bytes);
      files = new Map();
      res.entries.forEach(function (content, entry) { files.set(entry, content); });
      kind = 'brarchive';
      noted.archives = 1;
      noted.entries = res.entries.size;
    } else {
      /* 当 zip 解，再把里面的 .brarchive 展开 (Treat it as a zip and expand the .brarchive files inside) */
      const raw = await Zip.unzip(bytes);
      const expanded = Br.expand(raw);
      files = expanded.files;
      Object.assign(noted, expanded.stats);
      if (noted.archives > 0) kind = 'zip+brarchive';
    }

    return parse(files, name, kind, noted);
  }

  /* 从一个「已经摊平的 文件名→字节」表解析成包（供文件夹导入复用） (Parse a "flattened file name -> bytes" table into a pack (reused by folder import)) */
  async function parse(files, name, kind, noted) {
    noted = noted || { archives: 0, entries: 0, failed: 0 };
    kind = kind || 'folder';

    /* 找 terrain_texture.json（可能在根，也可能外面套一层文件夹） (Find terrain_texture.json (at the root or one folder down)) */
    let terrain = null;
    for (const n of files.keys()) {
      if (!n.toLowerCase().endsWith('textures/terrain_texture.json')) continue;
      try {
        const data = await readEntry(files, n);
        if (data) terrain = { path: n, root: n.slice(0, n.length - 'textures/terrain_texture.json'.length), json: JSON.parse(dec(data)) };
      } catch (e) { /*换下一个 (try the next one) */ }
      if (terrain) break;
    }
    /* 先把包里所有 png / tga 建成「文件名索引」。 (First index every png / tga in the pack by file name.)
       1.26.40 之后原版把清单和贴图一起封进 .brarchive，有的版本清单里一个方块都没有，（After 1.26.40 vanilla seals manifests and textures together in .brarchive, and some versions list no blocks at all,）
       甚至根本不给 terrain_texture.json —— 这时就靠这份索引按文件名认图。（or omit terrain_texture.json entirely -- that is when this file-name index identifies the images.） */
    const pngs = [];
    files.forEach(function (_d, n) { if (/\.(png|tga)$/i.test(n)) pngs.push(n); });
    const byBase = new Map();     /* stone.png → 全路径 (stone.png -> the full path) */
    const byStem = new Map();     /* grass ← grass_top.png（去掉 _top/_side 等） (grass <- grass_top.png (strip _top/_side and so on)) */
    pngs.forEach(function (n) {
      const base = baseName(n);
      if (!base) return;
      if (!byBase.has(base)) byBase.set(base, n);
      const stem = base.replace(FACE_SUF, '');
      if (stem && !byStem.has(stem)) byStem.set(stem, n);
    });

    if (!terrain) {
      /* 没清单也能用：把「文件名」当成贴图名，硬凑一份清单出来 (Works without a manifest: use file names as texture names and synthesise one) */
      if (!pngs.length) {
        const names = Array.from(files.keys()).slice(0, 6).join(', ');
        throw new Error('这个包里没有贴图（既没有 terrain_texture.json，也找不到 png）' +
          (noted.archives ? '，拆了 ' + noted.archives + ' 个封装包' : '') + '（前几个文件：' + names + '）');
      }
      const td = {};
      byBase.forEach(function (full, base) {
        td[base] = [full];
        const stem = base.replace(FACE_SUF, '');
        if (stem && !td[stem]) td[stem] = [full];
      });
      terrain = { path: '(按文件名推出来的清单)', root: '', json: { texture_data: td }, synthetic: true };
    }

    /* blocks.json 同样可能在根或 textures/ 下 (blocks.json may likewise be at the root or under textures/) */
    let blocksJson = null;
    for (const n of files.keys()) {
      if (!/(^|\/)blocks\.json$/i.test(n)) continue;
      try { const data = await readEntry(files, n); blocksJson = data ? JSON.parse(dec(data)) : null; } catch (e) { }
      if (blocksJson) break;
    }

    const pack = {
      name: name || '资源包',
      kind: kind,
      files: files,
      root: terrain.root,
      terrain: flattenTerrain(terrain.json),
      blocks: flattenBlocks(blocksJson),
      hasBlocksJson: !!blocksJson,
      archives: noted,
      pngCount: 0,
      byBase: byBase,
      byStem: byStem,
      synthetic: !!terrain.synthetic,
      stats: {
        png: pngs.length,
        terrain: 0, blocks: 0, synthetic: !!terrain.synthetic,
      },
    };
    pack.stats.terrain = pack.terrain.size;
    pack.stats.blocks = pack.blocks.size;
    files.forEach(function (_d, n) { if (/\.(png|tga)$/i.test(n)) pack.pngCount++; });
    return pack;
  }

  /* 直接把一个文件夹（文件名→字节 或 {lazy}）当资源包读，不做解压 (Read a folder (file name -> bytes, or {lazy}) as a resource pack without unpacking) */
  function openFromFiles(files, name) {
    return parse(files, name, 'folder', { archives: 0, entries: 0, failed: 0 });
  }

  /* terrain_texture.json → name -> [path...] */
  function flattenTerrain(json) {
    const out = new Map();
    const data = (json && json.texture_data) || {};
    Object.keys(data).forEach(function (key) {
      const entry = data[key];
      if (!entry) return;
      let list = entry.textures !== undefined ? entry.textures : entry;
      if (typeof list === 'string') list = [list];
      if (!Array.isArray(list)) return;
      const paths = [];
      list.forEach(function (t) {
        if (typeof t === 'string') paths.push(t);
        else if (t && typeof t === 'object' && t.path) paths.push(t.path);
      });
      if (paths.length) out.set(key.toLowerCase(), paths);
    });
    return out;
  }

  /* blocks.json → id -> { up, down, side } */
  function flattenBlocks(json) {
    const out = new Map();
    if (!json) return out;
    Object.keys(json).forEach(function (k) {
      if (k === 'format_version' || typeof json[k] !== 'object' || json[k] === null) return;
      const id = k.replace(/^minecraft:/, '').toLowerCase();
      const t = json[k].textures;
      if (!t) return;
      const faces = {};
      if (typeof t === 'string') { faces.up = faces.down = faces.side = t; }
      else if (typeof t === 'object') {
        faces.up = t.up || t.top || t.side || t.all;
        faces.down = t.down || t.bottom || t.side || t.all;
        faces.side = t.side || t.all || t.east || t.west;
      }
      if (faces.side || faces.up) out.set(id, faces);
    });
    return out;
  }

  /* 去掉形状后缀，找「同款基础方块」的贴图 (Strip the shape suffix and look for the texture of the base block) */
  const SHAPE = /_(slab|stairs|wall|fence|fence_gate|gate|door|trapdoor|button|pressure_plate|plate|carpet|pane|bars|sign|standing_sign|wall_sign|hanging_sign|head|skull|rod|chain|candle|cake|bed|banner|torch|campfire|lantern|fan)$/;
  function baseId(id) {
    let cur = id, guard = 0;
    while (guard++ < 4) {
      const next = cur.replace(SHAPE, '');
      if (next === cur) break;
      cur = next;
    }
    return cur;
  }

  function similarity(want, key) {
    if (want === key) return 1;
    const a = want.split('_').filter(Boolean), b = key.split('_').filter(Boolean);
    if (!a.length || !b.length) return 0;
    const setB = new Set(b);
    let hit = 0;
    a.forEach(function (w) { if (setB.has(w)) hit++; });
    let s = hit / Math.max(a.length, b.length);
    if (key.startsWith(want) || want.startsWith(key)) s += 0.25;
    return s;
  }

  /* 找到贴图的实际文件（包可能外面套了一层目录） (Find the texture's real file (packs may nest one directory deeper)) */
  function fileFor(pack, texturePath) {
    const want = String(texturePath).replace(/^\/+/, '');
    if (!want) return null;
    const withExt = /\.(png|tga)$/i.test(want) ? want : want + '.png';
    const tries = [pack.root + withExt, withExt, pack.root + withExt.replace(/^textures\//, '')];
    for (const t of tries) if (pack.files.has(t)) return t;
    /* 文件名索引：包的目录层级再怎么变，石头永远是 stone.png (File-name index: however the pack's directory levels change, stone is always stone.png) */
    const base = baseName(withExt);
    if (pack.byBase && pack.byBase.has(base)) {
      const hit = pack.byBase.get(base);
      if (pack.files.has(hit)) return hit;
    }
    const tail = withExt.split('/').slice(-1)[0].toLowerCase();
    for (const n of pack.files.keys()) {
      const low = n.toLowerCase();
      if (low === tail || low.endsWith('/' + tail)) return n;
    }
    return null;
  }

  /* 按「文件名」直接认方块（不依赖任何 json） (Identify blocks by file name alone (no JSON needed))
     返回 {faces:{up,down,side}, how:'文件名'} 或 null（Returns {faces:{up,down,side}, how:'file name'} or null） */
  function lookupByNames(pack, id) {
    if (!pack.byBase || !pack.byBase.size) return null;
    const base = baseId(id);
    const cands = nameCandidates(base);
    const find = function (names, extra) {
      for (let i = 0; i < names.length; i++) {
        const n = names[i];
        const list = extra ? [n, n + extra, n + '_top', n + '_all'] : [n];
        for (let j = 0; j < list.length; j++) {
          const full = pack.byBase.get(list[j]);
          if (full) return full;
        }
      }
      return null;
    };
    const sideNames = [];
    cands.forEach(function (c) {
      sideNames.push(c + '_side', c + '_front', c);
    });
    const side = find(sideNames) || find(cands);
    if (!side) {
      /* 还没有就去 _top 那张图（草方块这类只有顶面和侧面） (Fall back to the _top image (grass and the like only have top and side)) */
      const topOnly = [];
      cands.forEach(function (c) { topOnly.push(c + '_top', c); });
      const t = find(topOnly);
      if (!t) return null;
      return { faces: { up: t, down: t, side: t }, how: '文件名' };
    }
    const top = find(cands.map(function (c) { return c + '_top'; }).concat(cands)) || side;
    const bottom = find(cands.map(function (c) { return c + '_bottom'; }).concat([side])) || side;
    return { faces: { up: top, down: bottom, side: side }, how: '文件名' };
  }

  /* 单个包里查一个方块 (Look up one block within a single pack) */
  function lookup(pack, blockName) {
    const id = String(blockName || '').replace(/^minecraft:/, '').toLowerCase();
    if (!id) return null;
    const base = baseId(id);

    /* 一套 faces 到底有没有真图：没有就别报「命中」，直接换下一条路 (Whether a faces set really has images: without them do not report a hit, take the next route) */
    const usable = function (faces) {
      if (!faces) return false;
      const p = faces.side || faces.up || faces.down;
      return !!(p && fileFor(pack, p));
    };
    const finish = function (faces, how) {
      if (!usable(faces)) return null;
      if (!faces.side && faces.up) faces.side = faces.up;
      if (!faces.up && faces.side) faces.up = faces.side;
      if (!faces.down) faces.down = faces.up || faces.side;
      return { faces: faces, how: how };
    };

    /* 1) 官方映射 blocks.json (1) the official blocks.json mapping) */
    if (pack.blocks.has(id)) { const r = finish(pack.blocks.get(id), 'blocks.json'); if (r) return r; }
    if (base !== id && pack.blocks.has(base)) {
      const r = finish(pack.blocks.get(base), 'blocks.json·基础方块');
      if (r) return r;
    }

    /* 2) 直接按文件名认（清单被封装、清单里没这个方块、路径对不上，都靠这一层兜住） (2) identify by file name (covers wrapped manifests, missing entries and mismatched paths)) */
    const byName = lookupByNames(pack, id);
    if (byName) return byName;
    /* 3) terrain_texture.json 名字匹配，带 _top/_side/_bottom 分面 (3) terrain_texture.json name matching with _top/_side/_bottom faces) */
    const keys = Array.from(pack.terrain.keys());
    if (keys.length) {
      function best(target) {
        let bk = null, bs = 0;
        keys.forEach(function (k) {
          const s = similarity(target, k);
          if (s > bs) { bs = s; bk = k; }
        });
        return bs >= 0.5 ? { key: bk, s: bs } : null;
      }
      const side = best(base);
      const topH = best(base + '_top');
      const bottomH = best(base + '_bottom');
      const faces = {};
      if (topH && topH.s >= 0.99) faces.up = pack.terrain.get(topH.key)[0];
      if (bottomH && bottomH.s >= 0.99) faces.down = pack.terrain.get(bottomH.key)[0];
      if (side) faces.side = pack.terrain.get(side.key)[0];
      const r = finish(faces, side ? 'terrain_texture' : 'terrain_texture·分面');
      if (r) return r;
    }

    return null;
  }

  /* 贴图缺失时的替代顺序：先借同族方块的真图，实在没有才用灰块顶上。 (Substitutes when a texture is missing: borrow a real image from the same family first, use grey only as the last resort.)
     目的只有一个——别让缺图的位置变成黑洞，看着像模型破了。（The only goal is never leaving a hole where a texture is missing, which looks like a broken model.） */
  const FALLBACK_RULES = [
    [/^deepslate_(.+)$/, '$1'],                       /* 深板岩矿 → 同名普通矿 (Deepslate ore -> the normal ore of the same name) */
    [/^deepslate$/, 'stone'],
    [/^(cobbled_deepslate|polished_deepslate|deepslate_bricks|deepslate_tiles)$/, 'stone'],
    [/^(granite|diorite|andesite|tuff|calcite|blackstone|basalt|smooth_basalt)$/, 'stone'],
    [/^(coarse_dirt|podzol|rooted_dirt|mycelium|dirt_path|farmland)$/, 'dirt'],
    [/^(.+)_leaves$/, 'oak_leaves'],
    [/^(.+)_spike$/, '$1'],
    [/^(.+)_(bud|cluster|crystal)$/, '$1'],
    [/^(.+)_(slab|stairs|wall|fence|gate|door|trapdoor|button|plate|carpet|pane|bars)$/, '$1'],
    [/^(.+)_ore$/, 'stone'],
  ];

  function aliasesFor(name) {
    const out = [];
    FALLBACK_RULES.forEach(function (rule) {
      const alt = name.replace(rule[0], rule[1]);
      if (alt && alt !== name && out.indexOf(alt) < 0) out.push(alt);
    });
    return out;
  }

  /* ---------------- 多包叠加 + 拼图集 ---------------- (---------------- multi-pack stacking + atlas stitching ----------------) */

  /* packs：数组，越靠后优先级越高；blockNames：需要的方块名 (packs: array, later entries win; blockNames: the block names needed) */
  async function buildAtlas(packs, blockNames, opt) {
    opt = opt || {};
    /* 只留真装进来的包：恢复缓存时可能留下只有名字的占位项 (Keep only packs that really loaded: restoring a cache may leave name-only placeholders) */
    packs = (packs || []).filter(function (p) { return p && p.files && p.blocks && p.terrain; });
    const cell = opt.cell || CELL, grid = opt.grid || GRID;
    const canvas = document.createElement('canvas');
    canvas.width = grid * cell;
    canvas.height = grid * cell;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#2a2f38';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const tiles = new Map();
    const origin = new Map();        /* 方块名 -> 用的哪个包 (block name -> which pack is used) */
    const cache = new Map();         /* 包序号|路径 -> tile (pack index|path -> tile) */
    const missing = [];
    const borrowed = new Map();      /* 方块名 -> 借了谁的图 (block name -> whose image was borrowed) */
    const blank = [];                /* 连借都没得借，只能灰块顶上 (Nothing to borrow at all, so a grey block stands in) */
    const stats = { decoded: 0, reused: 0, atFull: false, readFail: 0, missFile: 0, decodeFail: 0 };
    let next = 0;

    /* 预热：先把这次要用的图并行读出来、解出来（一次 6 张）。 (Warm-up: read and decode the images needed this round in parallel (6 at a time).)
       不预热的话，下面按方块一个个 await，几十张图在手机上能拖好几秒；（Without warm-up the per-block awaits below stretch dozens of images over several seconds on a phone;）
       尤其桌面端每张都要过一次原生桥、手机端要过一次安装包读取。（especially on desktop where each image crosses the native bridge and on mobile where each crosses an install-package read.） */
    try {
      const jobs = [];
      const seen = new Set();
      for (const rawName of blockNames) {
        const norm = String(rawName).replace(/^minecraft:/, '').toLowerCase();
        if (!norm) continue;
        for (let i = packs.length - 1; i >= 0; i--) {
          const r = lookup(packs[i], norm);
          if (!r || !r.faces) continue;
          const pk = packs[i];
          ['side', 'up', 'down'].forEach(function (k) {
            const path = r.faces[k];
            if (!path) return;
            const f = fileFor(pk, path);
            if (!f) return;
            const key = i + '|' + f;
            if (seen.has(key)) return;
            seen.add(key);
            jobs.push({ pk: pk, f: f });
          });
          break;
        }
      }
      let cur = 0;
      const worker = async function () {
        while (cur < jobs.length) {
          const j = jobs[cur++];
          const bc = j.pk.__bmp || (j.pk.__bmp = new Map());
          if (bc.has(j.f)) continue;
          const pr = (async function () {
            const data = await readEntry(j.pk.files, j.f);
            if (!data) return null;
            try {
              const type = /\.tga$/i.test(j.f) ? 'image/x-tga' : 'image/png';
              return await createImageBitmap(new Blob([data], { type: type }));
            } catch (e) { return null; }
          })();
          bc.set(j.f, pr);
          await pr;
        }
      };
      const wn = Math.min(6, jobs.length);
      const ws = [];
      for (let k = 0; k < wn; k++) ws.push(worker());
      await Promise.all(ws);
    } catch (e) { /*预热失败不要紧，下面还会按需读 (a warm-up failure is fine: they are read on demand below) */ }

    async function tileOf(pack, index, path) {
      if (!path) return -1;
      const key = index + '|' + path;
      if (cache.has(key)) { stats.reused++; return cache.get(key); }
      const file = fileFor(pack, path);
      if (!file) { stats.missFile++; return -1; }
      if (next >= MAX_TILES) { stats.atFull = true; return -1; }
      /* 解出来的图按「包 + 文件路径」留着：重新拼图集（补包、改视野）时不用再读一遍、 (Decoded images are kept by "pack + file path", so restitching (adding packs, changing view) need not read them again,)
         再解一遍 —— 手机上重复解码几十张图就是几秒的卡顿。（decode again -- re-decoding dozens of images on a phone means seconds of stutter.） */
      const bcache = pack.__bmp || (pack.__bmp = new Map());
      let bmpP = bcache.get(file);
      if (!bmpP) {
        bmpP = (async function () {
          const data = await readEntry(pack.files, file);
          if (!data) return null;
          try {
            const type = /\.tga$/i.test(file) ? 'image/x-tga' : 'image/png';
            return await createImageBitmap(new Blob([data], { type: type }));
          } catch (e) { return null; }
        })();
        bcache.set(file, bmpP);
      }
      const bmp = await bmpP;
      if (!bmp) {
        if (!pack.files.has(file)) stats.missFile++; else stats.decodeFail++;
        return -1;
      }
      const id = next++;
      /* 画完不 close：图还留在缓存里，下次拼图集接着用 (Never close after drawing: the image stays cached for the next stitch) */
      ctx.drawImage(bmp, (id % grid) * cell, Math.floor(id / grid) * cell, cell, cell);
      cache.set(key, id);
      stats.decoded++;
      return id;
    }

    /* 连借都借不到时的兜底块：浅灰底 + 细噪点，绝不能是黑的。 (Fallback block when nothing can be borrowed: light grey with fine noise, never black.)
       水和岩浆例外——它们在哪个包里都是蓝的、橙的，画成灰的反而错。（Water and lava are exceptions: they are blue and orange in every pack, so drawing them grey would be wrong.） */
    function blankTile(name) {
      const ov = window.MCBE && window.MCBE.Overview;
      let color = null;
      try { color = ov && ov.colorFor ? ov.colorFor(name) : null; } catch (e) { color = null; }
      if (!color) color = /water/.test(name) ? '#3d7ea6' : (/lava|magma/.test(name) ? '#c45a28' : '#8b8f95');
      const key = 'blank|' + color;
      if (cache.has(key)) return cache.get(key);
      if (next >= MAX_TILES) { stats.atFull = true; return -1; }
      const id = next++;
      const px = (id % grid) * cell, py = Math.floor(id / grid) * cell;
      ctx.fillStyle = color;
      ctx.fillRect(px, py, cell, cell);
      /* 代替贴图不能是「雪花噪点」：一格才 16 像素，逐像素乱跳缩放后会变成 (A substitute texture must not be "snow noise": a cell is only 16 pixels and per-pixel flicker becomes visible once scaled)
         一层灰黑麻点，看着就像模型的洞。改成柔和的斑驳：按 2×2 小格微调亮度，（A layer of grey dots looked like a hole in the model, so it became soft mottling: brightness tweaked per 2x2 cell,）
         起伏只有几个百分点，像原版那种淡淡的石纹，不会抢眼。（varying only a few percent like vanilla's faint stone grain, never drawing attention.） */
      const rgb = (function (hex) {
        const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
        if (!m) return [139, 143, 149];
        const v = parseInt(m[1], 16);
        return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
      })(color);
      const clamp255 = function (v) { return Math.max(0, Math.min(255, Math.round(v))); };
      let seed = 0;
      for (let i = 0; i < name.length; i++) seed = (seed * 31 + name.charCodeAt(i)) & 0xffff;
      const rnd = function () { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
      const step = cell / 8;                      /* 16 像素的贴图放大到 32 像素格 → 每格 2 像素 (A 16-pixel texture upscaled into a 32-pixel cell -> 2 pixels per cell) */
      for (let ty = 0; ty < cell; ty += step) {
        for (let tx = 0; tx < cell; tx += step) {
          const r = rnd();
          const k = r < 0.16 ? 0.94 : (r > 0.86 ? 1.045 : (0.975 + r * 0.05));
          ctx.fillStyle = 'rgb(' + clamp255(rgb[0] * k) + ',' + clamp255(rgb[1] * k) + ',' + clamp255(rgb[2] * k) + ')';
          ctx.fillRect(px + tx, py + ty, step, step);
        }
      }
      cache.set(key, id);
      return id;
    }

    for (const rawName of blockNames) {
      const norm = String(rawName).replace(/^minecraft:/, '').toLowerCase();
      if (!norm) continue;
      let hit = null, hitPack = null, hitIndex = -1;
      /* 从高优先级（数组末尾）往前找 (Search from the highest priority (end of the array) backwards) */
      for (let i = packs.length - 1; i >= 0; i--) {
        const r = lookup(packs[i], norm);
        if (r) { hit = r; hitPack = packs[i]; hitIndex = i; break; }
      }
      /* 自己没有图：借同族方块的真图，别留黑洞 (No image of its own: borrow a real one from the same family instead of leaving a hole) */
      if (!hit) {
        const alts = aliasesFor(norm);
        for (let a = 0; a < alts.length && !hit; a++) {
          for (let i = packs.length - 1; i >= 0; i--) {
            const r = lookup(packs[i], alts[a]);
            if (r) { hit = r; hitPack = packs[i]; hitIndex = i; borrowed.set(norm, alts[a]); break; }
          }
        }
      }

      let up = -1, down = -1, side = -1;
      if (hit) {
        up = await tileOf(hitPack, hitIndex, hit.faces.up || hit.faces.side);
        down = await tileOf(hitPack, hitIndex, hit.faces.down || hit.faces.up || hit.faces.side);
        side = await tileOf(hitPack, hitIndex, hit.faces.side || hit.faces.up);
        if (side < 0 && up < 0) { up = side = down = -1; }
      }
      if (side < 0 && up < 0) {
        /* 一张真图都拿不到：灰块顶上，记下来让用户知道 (Not a single real image available: a grey block stands in, recorded so the user knows) */
        const t = blankTile(norm);
        if (t < 0) { missing.push({ name: norm, why: '图集格数已满' }); continue; }
        up = down = side = t;
        blank.push(norm);
        borrowed.delete(norm);
      } else {
        /* 个别面没图就借同方块其它面，别把 -1 传下去 (A missing face borrows another face of the same block; never pass -1 down) */
        if (up < 0) up = side >= 0 ? side : down;
        if (down < 0) down = side >= 0 ? side : up;
        if (side < 0) side = up;
      }
      tiles.set(norm, { up: up, down: down, side: side });
      if (hit) origin.set(norm, hitPack.name + '（' + hit.how + '）');
      if (stats.atFull) { missing.push({ name: norm, why: '图集格数已满' }); }
    }

    return {
      canvas: canvas, grid: grid, cell: cell, tiles: tiles, origin: origin,
      missing: missing, stats: stats,
      borrowed: borrowed, blank: blank,
      diag: {
        packs: packs.map(function (p) { return p.stats || { name: p.name }; }),
        readFail: stats.readFail, missFile: stats.missFile, decodeFail: stats.decodeFail,
        decoded: stats.decoded, blank: blank.length, borrowed: borrowed.size,
      },
    };
  }

  return { open: open, openFromFiles: openFromFiles, buildAtlas: buildAtlas, lookup: lookup, baseId: baseId, CELL: CELL, GRID: GRID };
});