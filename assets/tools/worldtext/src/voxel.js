/* 把区块的子区块数据铺成一块可以直接喂给 WebGL 的体素网格。 (Lay out a chunk's subchunk data as a voxel mesh that can be fed straight to WebGL.)
 *
 * 为什么不用图片：一个 64×64×384 的方块体积是 157 万格，如果每格贴一张 PNG，（* Why no images: a 64x64x384 block volume is 1.57 million cells, and a PNG per cell would blow up both）
 * 内存和显存都会爆。这里只存「每格是哪种方块」的编号（Uint8），纹理用程序（* memory and video memory. Only the id of "which block is in this cell" is stored (Uint8), with textures from）
 * 生成的 16×16 图案图集（256 KB 一整套），放大到极限也能看到方块自己的花纹。（* a procedurally generated 16x16 pattern atlas (256 KB for the set), so even fully zoomed in each block keeps its own pattern.）
 */
(function (root, factory) {
    const deps = (typeof module === 'object' && module.exports)
        ? { NBT: require('./nbt'), Subchunk: require('./subchunk') }
        : root.MCBE;
    const api = factory(deps.NBT, deps.Subchunk);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else (root.MCBE = root.MCBE || {}).Voxel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (NBT, Subchunk) {
    'use strict';

    const LEGACY = {
        0: 'minecraft:air', 1: 'minecraft:stone', 2: 'minecraft:grass_block', 3: 'minecraft:dirt',
        4: 'minecraft:cobblestone', 5: 'minecraft:oak_planks', 8: 'minecraft:water', 9: 'minecraft:water',
        10: 'minecraft:lava', 12: 'minecraft:sand', 13: 'minecraft:gravel', 14: 'minecraft:gold_ore',
        15: 'minecraft:iron_ore', 16: 'minecraft:coal_ore', 17: 'minecraft:oak_log',
        18: 'minecraft:oak_leaves', 20: 'minecraft:glass', 21: 'minecraft:lapis_ore',
        24: 'minecraft:sandstone', 45: 'minecraft:bricks', 49: 'minecraft:obsidian',
        56: 'minecraft:diamond_ore', 73: 'minecraft:redstone_ore', 79: 'minecraft:ice',
        80: 'minecraft:snow_block', 87: 'minecraft:netherrack', 89: 'minecraft:glowstone',
    };

    function legacyName(id) { return LEGACY[id] || 'minecraft:stone'; }

    function isAir(name) {
        const id = String(name || '').replace(/^minecraft:/, '');
        return id === 'air' || id === 'cave_air' || id === 'void_air';
    }

    /* 从存档里读世界种子（level.dat 的 RandomSeed，Long） (Read the world seed from the save (RandomSeed in level.dat, a Long)) */
    function readSeed(files) {
        if (!files || !files.get) return null;
        let path = null;
        files.forEach(function (_b, name) {
            if (!/(^|\/)level\.dat$/.test(name)) return;
            if (!path || name.length < path.length) path = name;
        });
        if (!path) return null;
        const bytes = files.get(path);
        let tags = null;
        try { tags = NBT.readAll(bytes.subarray(8)); } catch (e) { tags = null; }
        if (!tags || !tags.length) {
            try { tags = NBT.readAll(bytes); } catch (e) { return null; }
        }
        if (!tags || !tags.length) return null;
        const root = tags[0];
        let fields = root.v || [];
        /* 基岩版一般平铺，个别存档包了一层 Level (Bedrock is usually flat, but some saves wrap it in a Level layer) */
        const level = NBT.child(fields, 'Level');
        if (level && Array.isArray(level.v)) fields = level.v;
        const seed = NBT.child(fields, 'RandomSeed') || NBT.child(fields, 'seed');
        if (!seed) return null;
        if (seed.t === NBT.T.LONG) {
            const big = typeof seed.v === 'bigint' ? seed.v : BigInt(String(seed.v));
            return { text: big.toString(), big: big };
        }
        if (seed.t === NBT.T.INT || seed.t === NBT.T.SHORT) return { text: String(seed.v), big: BigInt(seed.v) };
        return null;
    }

    /* 世界范围：所有区块的 x/z 与它们的段范围 (World extent: x/z of every chunk and their section ranges) */
    function bounds(chunks, dim) {
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, count = 0;
        (chunks || []).forEach(function (chunk) {
            if (!chunk || chunk.dim !== dim) return;
            count++;
            if (chunk.x < minX) minX = chunk.x;
            if (chunk.x > maxX) maxX = chunk.x;
            if (chunk.z < minZ) minZ = chunk.z;
            if (chunk.z > maxZ) maxZ = chunk.z;
        });
        if (!count) return null;
        return { minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ, count: count };
    }

    /* sections: open.js 给的 Map('dim:x:z' -> {parts: Map(sub -> bytes)}) (sections: the Map('dim:x:z' -> {parts: Map(sub -> bytes)}) from open.js)
     * opt: { cx, cz, nx, nz, yMin, yMax, dim }
     * 返回 { w, h, d, yMin, yMax, data, names }，data 里 0 表示空气，（* Returns { w, h, d, yMin, yMax, data, names }, where 0 in data means air and）
     * 其余是 names 的下标（渲染器再按「面」去挑对应的贴图）（* the rest are indices into names (the renderer then picks the texture per face)） */
    function build(sections, opt) {
        const dim = opt.dim || 0;
        const nx = opt.nx, nz = opt.nz;
        const yMin = opt.yMin, yMax = opt.yMax;
        const w = nx * 16, d = nz * 16, h = yMax - yMin + 1;
        const data = new Uint8Array(w * d * h);
        const names = [''];
        const table = new Map();
        function idOf(name) {
            if (!name) return 0;
            const key = String(name);
            if (isAir(key)) return 0;   /* 空气永远占 0，不然整段空气会被当成实心方块画出来 (Air always occupies 0, otherwise an all-air section is drawn as solid blocks) */
            if (table.has(key)) return table.get(key);
            if (names.length >= 255) return 0;
            names.push(key);
            table.set(key, names.length - 1);
            return names.length - 1;
        }
        const stats = { sections: 0, blocks: 0, unknown: 0, parts: 0 };
        if (!sections) return { w: w, h: h, d: d, yMin: yMin, yMax: yMax, data: data, names: names, stats: stats };

        for (let gx = 0; gx < nx; gx++) {
            for (let gz = 0; gz < nz; gz++) {
                const group = sections.get(dim + ':' + (opt.cx + gx) + ':' + (opt.cz + gz));
                if (!group || !group.parts) continue;
                group.parts.forEach(function (bytes, sub) {
                    stats.parts++;
                    const sy = sub * 16;
                    if (sy + 15 < yMin || sy > yMax) return;
                    let st = null;
                    try { st = Subchunk.decodeSubchunk(bytes, true); }
                    catch (e) { st = null; stats.error = String((e && e.message) || e); }
                    if (!st) { stats.unknown++; return; }
                    if (st.empty) return;
                    if (st.unknown) { stats.unknown++; return; }
                    stats.sections++;
                    const ox = gx * 16, oz = gz * 16;

                    if (st.legacy) {
                        for (let i = 0; i < 4096; i++) {
                            const id = st.blocks[i];
                            if (!id) continue;
                            const y = sy + (i & 15);
                            if (y < yMin || y > yMax) continue;
                            const tile = idOf(legacyName(id));
                            if (!tile) continue;
                            data[((y - yMin) * d + oz + ((i >> 4) & 15)) * w + ox + ((i >> 8) & 15)] = tile;
                            stats.blocks++;
                        }
                        return;
                    }

                    const layers = st.layers || [];
                    /* 只看最底下那一层（水/草之类第二层装饰略过，避免一个格子画两遍） (Only the lowest layer counts (second-layer decoration such as water and grass is skipped so no cell is drawn twice)) */
                    let layer = null;
                    for (let n = 0; n < layers.length; n++) {
                        if (layers[n] && (layers[n].indices || layers[n].palette.length)) { layer = layers[n]; break; }
                    }
                    if (!layer) return;
                    const palette = layer.palette || [];
                    const tiles = new Uint8Array(palette.length);
                    for (let p = 0; p < palette.length; p++) tiles[p] = idOf(palette[p] ? palette[p].name : '');
                    if (!layer.indices) {
                        /* bits=0：整段一个方块 (bits=0: the whole section is one block) */
                        const tile = tiles[0];
                        if (!tile) return;
                        for (let i = 0; i < 4096; i++) {
                            const y = sy + (i & 15);
                            if (y < yMin || y > yMax) continue;
                            data[((y - yMin) * d + oz + ((i >> 4) & 15)) * w + ox + ((i >> 8) & 15)] = tile;
                            stats.blocks++;
                        }
                        return;
                    }
                    const indices = layer.indices;
                    for (let i = 0; i < 4096; i++) {
                        const tile = tiles[indices[i]] || 0;
                        if (!tile) continue;
                        const y = sy + (i & 15);
                        if (y < yMin || y > yMax) continue;
                        data[((y - yMin) * d + oz + ((i >> 4) & 15)) * w + ox + ((i >> 8) & 15)] = tile;
                        stats.blocks++;
                    }
                });
            }
        }
        return { w: w, h: h, d: d, yMin: yMin, yMax: yMax, data: data, names: names, stats: stats };
    }

    return { build, bounds, readSeed, isAir, legacyName };
});