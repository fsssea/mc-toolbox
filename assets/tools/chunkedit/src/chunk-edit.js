/* Read and rewrite one Bedrock subchunk (version 8 / 9).
 *
 * Decoding keeps the palette entries as raw NBT tags, so a block that is not
 * touched keeps every state it had. Encoding re-packs the index words and
 * grows the palette only when a new block is placed. Version 1 subchunks are
 * readable elsewhere but refused here: their block ids are numeric and there
 * is no name table to write back.
 */
(function (root, factory) {
    const deps = (typeof module === 'object' && module.exports)
        ? { NBT: require('../../worldtext/src/nbt') }
        : root.MCBE;
    const api = factory(deps.NBT);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else (root.MCBE = root.MCBE || {}).ChunkEdit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (NBT) {
    'use strict';

    const T = NBT.T;
    const AIR = ['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air'];

    function fullName(raw) {
        const text = String(raw == null ? '' : raw).trim();
        if (!text) return 'minecraft:air';
        return text.indexOf(':') >= 0 ? text : 'minecraft:' + text;
    }

    function isAir(name) {
        return AIR.indexOf(fullName(name)) >= 0;
    }

    function readStorage(bytes, offset) {
        if (offset >= bytes.length) throw new Error('子区块被截断');
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const header = bytes[offset++];
        if ((header & 1) !== 0) throw new Error('子区块使用运行时编号，无法直接编辑');
        const bits = header >>> 1;
        if (bits > 16) throw new Error('子区块位数 ' + bits);
        let indices = null;
        if (bits > 0) {
            const perWord = Math.floor(32 / bits);
            const words = Math.ceil(4096 / perWord);
            if (offset + words * 4 > bytes.length) throw new Error('子区块被截断');
            indices = new Uint16Array(4096);
            const mask = bits === 16 ? 0xffff : (1 << bits) - 1;
            for (let i = 0; i < 4096; i++) {
                const word = Math.floor(i / perWord);
                const shift = (i % perWord) * bits;
                indices[i] = (view.getUint32(offset + word * 4, true) >>> shift) & mask;
            }
            offset += words * 4;
        }
        let paletteSize = 1;
        if (bits > 0) {
            if (offset + 4 > bytes.length) throw new Error('子区块调色板被截断');
            paletteSize = view.getInt32(offset, true);
            offset += 4;
            if (paletteSize < 1 || paletteSize > 4096) throw new Error('子区块调色板大小 ' + paletteSize);
        }
        const read = NBT.readRoots(bytes, paletteSize, offset);
        if (read.tags.length !== paletteSize) throw new Error('子区块调色板不完整');
        return { bits: bits, indices: indices, palette: read.tags, offset: read.offset };
    }

    /** @returns {{version:number, sectionY:number|null, storages:number, layers:Array, dirty:boolean}} */
    function decode(bytes) {
        if (!bytes || bytes.length < 2) throw new Error('空的子区块');
        const version = bytes[0];
        if (version === 1) throw new Error('旧版（版本 1）子区块只读，不能编辑');
        if (version !== 8 && version !== 9) throw new Error('不支持的子区块版本 ' + version);
        if (version === 9 && bytes.length < 3) throw new Error('子区块被截断');
        const storages = bytes[1];
        if (!storages) throw new Error('子区块没有存储层');
        let offset = version === 9 ? 3 : 2;
        const sectionY = version === 9 ? (bytes[2] << 24) >> 24 : null;
        const layers = [];
        for (let i = 0; i < storages; i++) {
            const layer = readStorage(bytes, offset);
            layers.push(layer);
            offset = layer.offset;
        }
        return { version: version, sectionY: sectionY, storages: storages, layers: layers, dirty: false };
    }

    function paletteName(tag) {
        const fields = tag && tag.v;
        if (!fields) return '';
        for (let i = 0; i < fields.length; i++) {
            if (fields[i].n === 'name') return String(fields[i].v == null ? '' : fields[i].v);
        }
        return NBT.str(fields, 'name') || '';
    }

    function paletteOf(layer) {
        return layer.palette.map(function (tag) { return paletteName(tag); });
    }

    function stateNames(layer) {
        return paletteOf(layer).map(fullName);
    }

    function layerIndices(layer) {
        if (layer.indices) return layer.indices;
        const flat = new Uint16Array(4096);
        return flat;
    }

    function at(x, y, z) {
        return ((x & 15) << 8) | ((z & 15) << 4) | (y & 15);
    }

    function nameAt(decoded, x, y, z) {
        if (!decoded) return '';
        const i = at(x, y, z);
        let first = '';
        for (let n = 0; n < decoded.layers.length; n++) {
            const layer = decoded.layers[n];
            const names = stateNames(layer);
            const index = layer.indices ? layer.indices[i] : 0;
            const name = fullName(names[index]);
            if (!first) first = name;
            if (!isAir(name)) return name;
        }
        return first || 'minecraft:air';
    }

    function versionOf(layer) {
        for (let i = 0; i < layer.palette.length; i++) {
            const fields = layer.palette[i] && layer.palette[i].v;
            if (!fields) continue;
            for (let k = 0; k < fields.length; k++) {
                if (fields[k].n === 'version' && fields[k].t === T.INT) return fields[k].v;
            }
        }
        return null;
    }

    function newEntry(name, version) {
        const fields = [
            { t: T.STRING, n: 'name', v: fullName(name) },
            { t: T.COMPOUND, n: 'states', v: [] },
        ];
        if (version != null) fields.push({ t: T.INT, n: 'version', v: version });
        return { t: T.COMPOUND, n: '', v: fields };
    }

    /** Place a block in layer 0 of a decoded subchunk. Returns true if changed. */
    function place(decoded, x, y, z, name) {
        if (!decoded || !decoded.layers.length) throw new Error('子区块没有图层');
        const layer = decoded.layers[0];
        const want = fullName(name);
        if (!layer.indices) layer.indices = new Uint16Array(4096);
        const index = layer.indices;
        const slot = at(x, y, z);
        const names = paletteOf(layer);
        let found = -1;
        for (let i = 0; i < names.length; i++) {
            if (fullName(names[i]) === want) { found = i; break; }
        }
        if (found < 0) {
            if (layer.palette.length >= 4096) throw new Error('调色板已满');
            layer.palette.push(newEntry(want, versionOf(layer)));
            found = layer.palette.length - 1;
        }
        if (index[slot] === found && !isAir(want)) return false;
        if (index[slot] === found) return false;
        index[slot] = found;
        decoded.dirty = true;
        return true;
    }

    /* 造一个全空气的空段（存档里本来没有这一段时，往里放方块要先有它） (Create an all-air empty section (it must exist before blocks can be placed into a save that lacked it)) */
    function blankSection(version, sectionY) {
        return {
            version: version || 9,
            sectionY: sectionY,
            layers: [{
                bits: 1,
                palette: [newEntry('minecraft:air', null)],
                indices: new Uint16Array(4096),
            }],
            dirty: true,
        };
    }

    /* 整段清空：调色板只剩空气，4096 格全指过去。第二层（水/半砖）一起清， (Clear the whole section: the palette keeps only air and all 4096 cells point to it. Clear the second layer (water/slabs) too,)
     * 否则清完地表下面还留着一层水。（* otherwise a layer of water remains under the surface after clearing.） */
    function clearSection(decoded) {
        if (!decoded || !decoded.layers.length) return false;
        decoded.layers.forEach(function (layer) {
            if (!layer) return;
            const version = versionOf(layer);
            layer.palette.length = 0;
            layer.palette.push(newEntry('minecraft:air', version));
            layer.indices = new Uint16Array(4096);
        });
        decoded.dirty = true;
        return true;
    }

    /* 一层（y 取 0..15）整层填成同一个方块 (Fill one layer (y from 0..15) entirely with the same block) */
    function fillLayer(decoded, yLocal, name) {
        if (!decoded || !decoded.layers.length) throw new Error('子区块没有图层');
        const layer = decoded.layers[0];
        const want = fullName(name);
        if (!layer.indices) layer.indices = new Uint16Array(4096);
        const names = paletteOf(layer);
        let found = -1;
        for (let i = 0; i < names.length; i++) {
            if (fullName(names[i]) === want) { found = i; break; }
        }
        if (found < 0) {
            if (layer.palette.length >= 4096) throw new Error('调色板已满');
            layer.palette.push(newEntry(want, versionOf(layer)));
            found = layer.palette.length - 1;
        }
        for (let x = 0; x < 16; x++) {
            for (let z = 0; z < 16; z++) layer.indices[at(x, yLocal & 15, z)] = found;
        }
        decoded.dirty = true;
        return 256;
    }

    /* 整个 16×16×16 段填满（Y 切层里铺满三层时用得上） (Fill the whole 16x16x16 section (used when filling three layers in a Y slice)) */
    function fillSection(decoded, name) {
        if (!decoded || !decoded.layers.length) throw new Error('子区块没有图层');
        const layer = decoded.layers[0];
        const want = fullName(name);
        if (!layer.indices) layer.indices = new Uint16Array(4096);
        const names = paletteOf(layer);
        let found = -1;
        for (let i = 0; i < names.length; i++) {
            if (fullName(names[i]) === want) { found = i; break; }
        }
        if (found < 0) {
            if (layer.palette.length >= 4096) throw new Error('调色板已满');
            layer.palette.push(newEntry(want, versionOf(layer)));
            found = layer.palette.length - 1;
        }
        layer.indices.fill(found);
        decoded.dirty = true;
        return 4096;
    }

    /* 这一层现在有几个非空气方块（清空/填充后用来核对） (How many non-air blocks this layer currently holds (used to verify after clearing/filling)) */
    function countLayer(decoded, yLocal) {
        if (!decoded || !decoded.layers.length) return 0;
        const layer = decoded.layers[0];
        const names = stateNames(layer);
        const idx = layer.indices || new Uint16Array(4096);
        let n = 0;
        for (let x = 0; x < 16; x++) {
            for (let z = 0; z < 16; z++) {
                if (!isAir(fullName(names[idx[at(x, yLocal & 15, z)]]))) n++;
            }
        }
        return n;
    }
    function countSection(decoded) {
        if (!decoded || !decoded.layers.length) return 0;
        const layer = decoded.layers[0];
        const names = stateNames(layer);
        const idx = layer.indices || new Uint16Array(4096);
        let n = 0;
        for (let i = 0; i < 4096; i++) if (!isAir(fullName(names[idx[i]]))) n++;
        return n;
    }

    function neededBits(count) {
        let bits = 1;
        while ((1 << bits) < count && bits < 16) bits++;
        return bits;
    }

    function encode(decoded) {
        const parts = [];
        parts.push(Uint8Array.of(decoded.version, decoded.layers.length));
        if (decoded.version === 9) parts.push(Uint8Array.of(decoded.sectionY & 0xff));
        decoded.layers.forEach(function (layer) {
            const bits = neededBits(Math.max(1, layer.palette.length));
            parts.push(Uint8Array.of((bits << 1) & 0xff));
            const perWord = Math.floor(32 / bits);
            const words = Math.ceil(4096 / perWord);
            const out = new Uint8Array(words * 4);
            const view = new DataView(out.buffer);
            const mask = bits === 16 ? 0xffff : (1 << bits) - 1;
            const index = layer.indices || new Uint16Array(4096);
            for (let w = 0; w < words; w++) {
                let word = 0;
                for (let k = 0; k < perWord; k++) {
                    const i = w * perWord + k;
                    if (i >= 4096) break;
                    word |= (index[i] & mask) << (k * bits);
                }
                view.setUint32(w * 4, word >>> 0, true);
            }
            parts.push(out);
            const head = new Uint8Array(4);
            new DataView(head.buffer).setInt32(0, layer.palette.length, true);
            parts.push(head);
            parts.push(NBT.writeAll(layer.palette));
        });
        let total = 0;
        parts.forEach(function (part) { total += part.length; });
        const bytes = new Uint8Array(total);
        let offset = 0;
        parts.forEach(function (part) { bytes.set(part, offset); offset += part.length; });
        return bytes;
    }

    /** Re-read written bytes and check the block that was placed. */
    function verify(bytes, x, y, z, name) {
        const again = decode(bytes);
        const got = nameAt(again, x, y, z);
        return fullName(got) === fullName(name);
    }

    return {
        decode: decode,
        encode: encode,
        verify: verify,
        place: place,
        clearSection: clearSection,
        blankSection: blankSection,
        fillLayer: fillLayer,
        fillSection: fillSection,
        countLayer: countLayer,
        countSection: countSection,
        nameAt: nameAt,
        paletteNames: function (layer) { return paletteOf(layer); },
        fullName: fullName,
        isAir: isAir,
    };
});
