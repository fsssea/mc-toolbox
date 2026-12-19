/* Java Edition worlds (Anvil / .mca region files).
 *
 * The chunk editor itself only knows one representation: a Bedrock v9
 * subchunk byte string per 16³ section. So this file does the translating in
 * both directions and hands the editor a session that looks exactly like the
 * Bedrock one (chunks / sections.parts / records / build).
 *
 *   region chunk (big-endian NBT, zlib)  ->  Bedrock v9 subchunk bytes
 *   Bedrock v9 subchunk bytes            ->  block_states + packed longs
 *
 * Anything the editor does not touch keeps its original compressed bytes, so
 * a 400-chunk region is not recompressed just because one block moved.
 */
(function (root, factory) {
    const isNode = typeof module === 'object' && module.exports;
    const deps = isNode
        ? {
            BNBT: require('./bnbt'),
            ChunkEdit: require('./chunk-edit'),
            Zip: require('../../worldtext/src/zip'),
            inflate: require('../../worldtext/src/inflate').inflate,
            deflate: require('./deflate').deflate,
        }
        : {
            BNBT: root.MCBE.BNBT,
            ChunkEdit: root.MCBE.ChunkEdit,
            Zip: root.MCBE.Zip,
            inflate: root.MCBE.inflate,
            deflate: root.MCBE.deflate,
        };
    const api = factory(deps.BNBT, deps.ChunkEdit, deps.Zip, deps.inflate, deps.deflate, root);
    if (isNode) module.exports = api;
    else (root.MCBE = root.MCBE || {}).JavaEdit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (BNBT, ChunkEdit, Zip, inflate, deflate, root) {
    'use strict';

    const T = BNBT.T;
    const SECTOR = 4096;
    /* 1.13 起才有 block 名调色板；再老的是数字 ID + 一张全局表，这里不猜 (Block-name palettes exist only from 1.13; older saves use numeric IDs plus a global table, which is not guessed here) */
    const MIN_DATAVERSION = 1500;
    /* 调色板项要带一个 version，基岩侧只是原样带着，不会用它做判断 (Palette entries carry a version; the Bedrock side keeps it verbatim and never uses it for decisions) */
    const BEDROCK_VERSION = 17825808;

    const DIMS = [
        { dim: 0, dir: 'region', name: '主世界' },
        { dim: 1, dir: 'DIM-1/region', name: '下界' },
        { dim: 2, dir: 'DIM1/region', name: '末地' },
    ];

    function gzipDecode(bytes) {
        if (typeof process !== 'undefined' && process.versions && process.versions.node) {
            const zlib = require('zlib');
            const out = zlib.gunzipSync(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
            return Promise.resolve(new Uint8Array(out.buffer, out.byteOffset, out.byteLength));
        }
        if (typeof DecompressionStream === 'function') {
            return (async function () {
                try {
                    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
                    return new Uint8Array(await new Response(stream).arrayBuffer());
                } catch (e) {
                    return gzipPure(bytes);
                }
            })();
        }
        return Promise.resolve(gzipPure(bytes));
    }

    function gzipPure(bytes) {
        const f = (typeof globalThis !== 'undefined' ? globalThis : root).fflate;
        if (!f) throw new Error('这个区块是 gzip 压缩的，当前设备解不开');
        return f.gunzipSync(bytes);
    }

    /* ---------------- packed long arrays ---------------- */
    function bitsFor(count) {
        if (count <= 1) return 0;
        let bits = 4;
        while ((1 << bits) < count) bits++;
        return bits;
    }

    function unpackLongs(longs, bits, count) {
        const out = new Uint16Array(count);
        if (!bits || !longs || !longs.length) return out;
        const per = Math.floor(64 / bits);
        const mask = (1n << BigInt(bits)) - 1n;
        for (let i = 0; i < count; i++) {
            const word = longs[Math.floor(i / per)];
            if (word === undefined) break;
            const shift = BigInt((i % per) * bits);
            out[i] = Number((BigInt.asUintN(64, word) >> shift) & mask);
        }
        return out;
    }

    function packLongs(indices, bits) {
        if (!bits) return [];
        const per = Math.floor(64 / bits);
        const words = new Array(Math.ceil(indices.length / per)).fill(0n);
        for (let i = 0; i < indices.length; i++) {
            const w = Math.floor(i / per);
            const shift = BigInt((i % per) * bits);
            words[w] |= BigInt(indices[i] & 0xffff) << shift;
        }
        return words.map(function (v) { return BigInt.asIntN(64, v); });
    }

    /* Bedrock stores blocks x-major (x<<8|z<<4|y); Java is y-major (y<<8|z<<4|x). */
    function reorder(index, toBedrock) {
        const out = new Uint16Array(4096);
        for (let y = 0; y < 16; y++) {
            for (let z = 0; z < 16; z++) {
                for (let x = 0; x < 16; x++) {
                    const java = (y << 8) | (z << 4) | x;
                    const bedrock = (x << 8) | (z << 4) | y;
                    if (toBedrock) out[bedrock] = index[java];
                    else out[java] = index[bedrock];
                }
            }
        }
        return out;
    }

    /* ---------------- Java palette <-> Bedrock palette ---------------- */
    function javaEntryToBedrockTag(entry) {
        const name = (entry && entry.t === T.COMPOUND && BNBT.str(entry.v, 'Name')) || 'minecraft:air';
        const props = BNBT.child(entry.v, 'Properties');
        const states = [];
        if (props && props.t === T.COMPOUND) {
            props.v.forEach(function (p) {
                states.push({ t: T.STRING, n: p.n, v: String(p.v) });
            });
        }
        return {
            t: T.COMPOUND, n: '', v: [
                { t: T.STRING, n: 'name', v: name },
                { t: T.COMPOUND, n: 'states', v: states },
                { t: T.INT, n: 'version', v: BEDROCK_VERSION },
            ],
        };
    }

    function bedrockTagToJavaEntry(tag) {
        const name = BNBT.str(tag.v, 'name') || 'minecraft:air';
        const states = BNBT.child(tag.v, 'states');
        const fields = [{ t: T.STRING, n: 'Name', v: name }];
        if (states && states.t === T.COMPOUND && states.v.length) {
            fields.push({
                t: T.COMPOUND, n: 'Properties',
                v: states.v.map(function (s) {
                    return { t: T.STRING, n: s.n, v: String(s.v == null ? '' : s.v) };
                }),
            });
        }
        return { t: T.COMPOUND, n: '', v: fields };
    }

    /* ---------------- one section, both directions ---------------- */
    function sectionHolder(chunkTag) {
        /* 1.18+ keeps sections at the root, 1.13–1.17 inside Level */
        const flat = BNBT.child(chunkTag.v, 'sections');
        if (flat && flat.t === T.LIST) return { tag: flat, nested: false };
        const level = BNBT.child(chunkTag.v, 'Level');
        if (level && level.t === T.COMPOUND) {
            const inside = BNBT.child(level.v, 'Sections');
            if (inside && inside.t === T.LIST) return { tag: inside, nested: true };
        }
        return null;
    }

    function sectionPalette(sec) {
        const states = BNBT.child(sec.v, 'block_states');
        if (states && states.t === T.COMPOUND) {
            const palette = BNBT.child(states.v, 'palette');
            const data = BNBT.child(states.v, 'data');
            return { palette: palette && palette.t === T.LIST ? palette.v.items : null, data: data && data.t === T.LONG_ARRAY ? data.v : null };
        }
        const legacyPalette = BNBT.child(sec.v, 'Palette');
        const legacyData = BNBT.child(sec.v, 'BlockStates');
        if (legacyPalette && legacyPalette.t === T.LIST) {
            return { palette: legacyPalette.v.items, data: legacyData && legacyData.t === T.LONG_ARRAY ? legacyData.v : null };
        }
        return null;
    }

    /** Java section compound -> Bedrock v9 subchunk bytes (or null when empty). */
    function toBedrockSection(sec, sectionIndex) {
        const holder = sectionPalette(sec);
        if (!holder || !holder.palette || !holder.palette.length) return null;
        const palette = holder.palette.map(javaEntryToBedrockTag);
        const bits = bitsFor(palette.length);
        let indices;
        if (!bits) {
            indices = new Uint16Array(4096);
        } else {
            indices = reorder(unpackLongs(holder.data, bits, 4096), true);
        }
        const decoded = {
            version: 9,
            sectionY: (sectionIndex * 16) & 0xff,
            layers: [{ bits: bits || 1, palette: palette, indices: indices }],
            dirty: false,
        };
        return ChunkEdit.encode(decoded);
    }

    /* 1.13–1.17 把调色板写成 ["minecraft:oak_log[axis=y]", ...] 的字符串， (1.13-1.17 wrote the palette as strings like ["minecraft:oak_log[axis=y]", ...],)
       1.18 起才是 {Name, Properties} 的 compound。写回时跟着这个区块原来的（Only from 1.18 is it a {Name, Properties} compound. Write-back follows the chunk's original）
       风格走，免得往旧存档里塞新格式、游戏直接不认。（style so a new format is not pushed into an old save where the game rejects it.） */
    function legacyEntryName(tag) {
        const name = BNBT.str(tag.v, 'name') || 'minecraft:air';
        const states = BNBT.child(tag.v, 'states');
        if (!states || !states.v.length) return name;
        const props = states.v.map(function (s) { return s.n + '=' + String(s.v == null ? '' : s.v); });
        return name + '[' + props.join(',') + ']';
    }

    /** Bedrock v9 subchunk bytes -> Java section compound. */
    function toJavaSection(bytes, sectionIndex, style) {
        const decoded = ChunkEdit.decode(bytes);
        const layer = decoded.layers[0];
        const indices = layer.indices || new Uint16Array(4096);
        const javaIndex = reorder(indices, false);
        const legacy = style === 'legacy';
        const palette = legacy
            ? layer.palette.map(function (tag) {
                return { t: T.STRING, n: '', v: legacyEntryName(tag) };
            })
            : layer.palette.map(bedrockTagToJavaEntry);
        const bits = bitsFor(palette.length);
        const fields = [{ t: T.BYTE, n: 'Y', v: sectionIndex }];
        if (legacy) {
            fields.push({ t: T.LIST, n: 'Palette', v: { et: T.STRING, items: palette } });
            if (bits) fields.push({ t: T.LONG_ARRAY, n: 'BlockStates', v: packLongs(javaIndex, bits) });
        } else {
            const states = [
                { t: T.LIST, n: 'palette', v: { et: T.COMPOUND, items: palette } },
            ];
            if (bits) states.push({ t: T.LONG_ARRAY, n: 'data', v: packLongs(javaIndex, bits) });
            fields.push({ t: T.COMPOUND, n: 'block_states', v: states });
        }
        return { t: T.COMPOUND, n: '', v: fields };
    }

    function sectionAt(sec) {
        const y = BNBT.child(sec.v, 'Y');
        return y ? (y.v << 24) >> 24 : 0;
    }

    /* ---------------- region files ---------------- */
    function readRegion(bytes) {
        if (bytes.length < 2 * SECTOR) throw new Error('region 文件太小');
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const list = [];
        for (let i = 0; i < 1024; i++) {
            const entry = view.getUint32(i * 4, false);
            const sector = entry >>> 8;
            const count = entry & 0xff;
            if (!sector || !count) continue;
            const at = sector * SECTOR;
            if (at + 5 > bytes.length) continue;
            const length = view.getUint32(at, false);
            if (length < 1 || at + 4 + length > bytes.length) continue;
            const comp = bytes[at + 4];
            const payload = bytes.subarray(at + 5, at + 4 + length);
            list.push({
                slot: i,
                cx: i & 31,
                cz: i >> 5,
                timestamp: view.getUint32(SECTOR + i * 4, false),
                comp: comp,
                payload: payload,
            });
        }
        return list;
    }

    async function readChunkTag(entry) {
        let raw;
        if (entry.comp === 1) raw = await gzipDecode(entry.payload);
        else if (entry.comp === 2) {
            try { raw = await inflate(entry.payload, 'deflate'); }
            catch (e) { raw = await inflate(entry.payload, 'deflate-raw'); }
        } else if (entry.comp === 3) raw = entry.payload;
        else if (entry.comp === 4) throw new Error('这个区块用 LZ4 压缩，暂不支持');
        else throw new Error('未知的区块压缩方式 ' + entry.comp);
        return BNBT.read(raw);
    }

    /** Write one region from a list of {slot, cx, cz, timestamp, comp, payload}. */
    function packRegion(entries) {
        const count = entries.length;
        const dataParts = [];
        let sector = 2;
        const header = new Uint8Array(2 * SECTOR);
        const hv = new DataView(header.buffer);
        entries.forEach(function (entry) {
            const need = Math.ceil((entry.payload.length + 5) / SECTOR);
            if (need > 255) throw new Error('区块 (' + entry.cx + ',' + entry.cz + ') 太大，一个 region 存不下');
            hv.setUint32(entry.slot * 4, ((sector << 8) | need) >>> 0, false);
            hv.setUint32(SECTOR + entry.slot * 4, entry.timestamp >>> 0, false);
            const head = new Uint8Array(5);
            new DataView(head.buffer).setUint32(0, entry.payload.length + 1, false);
            head[4] = entry.comp;
            dataParts.push({ sector: sector, bytes: head, body: entry.payload, total: need * SECTOR });
            sector += need;
        });
        const out = new Uint8Array(sector * SECTOR);
        out.set(header, 0);
        dataParts.forEach(function (part) {
            const at = part.sector * SECTOR;
            out.set(part.bytes, at);
            out.set(part.body, at + 5);
        });
        return out;
    }

    /* ---------------- open a Java world ---------------- */
    function findRoot(files) {
        let best = null;
        files.forEach(function (_b, name) {
            if (!/(^|\/)level\.dat$/i.test(name)) return;
            if (!best || name.length < best.length) best = name;
        });
        return best ? best.replace(/level\.dat$/i, '') : null;
    }

    function isJavaWorld(files) {
        if (!files || !files.size) return false;
        const rootDir = findRoot(files);
        if (!rootDir && rootDir !== '') return false;
        let hasRegion = false;
        let hasDb = false;
        files.forEach(function (_b, name) {
            if (name.indexOf(rootDir) !== 0) return;
            if (/region[^/]*\/r\.-?\d+\.-?\d+\.mca$/i.test(name)) hasRegion = true;
            if (/(^|\/)db\/CURRENT$/i.test(name)) hasDb = true;
        });
        return hasRegion && !hasDb;
    }

    async function openJavaWorld(input, fileName, options) {
        const opts = options || {};
        /* 调用方可能已经把 zip 拆过一遍（要先判断这是不是 Java 存档） (The caller may have already unpacked the zip once (so first decide whether this is a Java save)) */
        const files = (input instanceof Map) ? input : await Zip.unzip(input);
        const rootDir = findRoot(files);
        if (rootDir === null) throw new Error('压缩包里没有 level.dat，不是 Java 存档');
        const levelBytes = files.get(rootDir + 'level.dat');
        let levelTag = null;
        let seed = null;
        let version = null;
        let levelName = fileName.replace(/\.zip$/i, '');
        try {
            let raw = levelBytes;
            if (levelBytes[0] === 0x1f && levelBytes[1] === 0x8b) raw = await gzipDecode(levelBytes);
            levelTag = BNBT.read(raw);
            seed = javaSeed(levelTag);
            /* DataVersion 在原版里放在 Data 下，个别工具导出的放在根上 (DataVersion lives under Data in vanilla; some tools export it at the root) */
            const dataTag = BNBT.child(levelTag.v, 'Data');
            version = BNBT.num(levelTag.v, 'DataVersion');
            if (version == null && dataTag && dataTag.t === T.COMPOUND) version = BNBT.num(dataTag.v, 'DataVersion');
            if (dataTag && dataTag.t === T.COMPOUND) {
                const ln = BNBT.str(dataTag.v, 'LevelName');
                if (ln) levelName = ln;
            }
        } catch (e) { /*单看 region 也能编辑，level.dat 坏了不算致命 (region alone is editable, so a broken level.dat is not fatal) */ }

        if (version && version < MIN_DATAVERSION) {
            throw new Error('这是 1.12 及更早的存档（DataVersion ' + version + '），方块用数字 ID 存储，只能读不能改');
        }

        const session = {
            java: true,
            fileName: fileName,
            files: files,
            rootDir: rootDir,
            levelName: levelName,
            seed: seed,
            dataVersion: version,
            chunks: [],
            sections: new Map(),
            records: [],
            regions: new Map(),          /* "DIM-1/region/r.0.0.mca" -> {entries, original} */
            edited: new Map(),           /* "dim:x:z" -> Map(sub -> bedrock bytes) */
            warnings: [],
            build: null,
            markEdited: null,
        };

        const regionFiles = [];
        files.forEach(function (data, name) {
            if (!/\.mca$/i.test(name)) return;
            if (name.indexOf(rootDir) !== 0) return;
            const rel = name.slice(rootDir.length);
            let dim = 0;
            if (/^DIM-1\/region\//i.test(rel)) dim = 1;
            else if (/^DIM1\/region\//i.test(rel)) dim = 2;
            else if (!/^region\//i.test(rel)) return;
            regionFiles.push({ name: name, rel: rel, dim: dim, data: data });
        });
        if (!regionFiles.length) throw new Error('这个 Java 存档里没有 region/*.mca');

        const onProgress = opts.onProgress || function () { };
        let done = 0;
        for (let i = 0; i < regionFiles.length; i++) {
            const rf = regionFiles[i];
            let entries;
            try { entries = readRegion(rf.data); }
            catch (e) { session.warnings.push(rf.rel + '：' + e.message); continue; }
            const store = { file: rf, entries: entries, original: entries.map(function (e) { return e.payload; }) };
            session.regions.set(rf.name, store);
            for (let k = 0; k < entries.length; k++) {
                const entry = entries[k];
                done++;
                if (opts.signal && opts.signal.aborted) throw new Error('已取消');
                let tag;
                try { tag = await readChunkTag(entry); }
                catch (e) {
                    session.warnings.push('区块 ' + entry.cx + ',' + entry.cz + '：' + e.message);
                    continue;
                }
                const holder = sectionHolder(tag);
                const parts = new Map();
                if (holder) {
                    const items = holder.tag.v.items;
                    for (let s = 0; s < items.length; s++) {
                        const sec = items[s];
                        if (!sec || sec.t !== T.COMPOUND) continue;
                        const index = sectionAt(sec);
                        const holder2 = sectionPalette(sec);
                        if (!holder2 || !holder2.palette) continue;
                        /* 只有空气的段直接跳过，省掉 400 个区块 × 24 段的解码 (Skip sections that are all air, saving the decoding of 400 chunks x 24 sections) */
                        if (holder2.palette.length === 1) {
                            const only = javaEntryToBedrockTag(holder2.palette[0]);
                            const nm = BNBT.str(only.v, 'name');
                            if (!nm || /(^|:)air$/.test(nm) || /cave_air|void_air/.test(nm)) continue;
                        }
                        const bytes = toBedrockSection(sec, index);
                        if (bytes) parts.set(index, bytes);
                    }
                }
                const key = rf.dim + ':' + entry.cx + ':' + entry.cz;
                session.chunks.push({ dim: rf.dim, x: entry.cx, z: entry.cz, region: rf.name, slot: entry.slot, java: true });
                session.sections.set(key, { parts: parts, version: 9, java: true });
                session.regionOfKey = session.regionOfKey || new Map();
                session.regionOfKey.set(key, { file: rf.name, slot: entry.slot, tag: tag, entry: entry });
                if (done % 40 === 0) {
                    onProgress({ stage: '区块', done: done, total: null, chunks: session.chunks.length });
                    await new Promise(function (r) { setTimeout(r, 0); });
                }
            }
        }
        onProgress({ stage: '区块', done: done, total: done, chunks: session.chunks.length });

        session.chunks.sort(function (a, b) {
            if (a.dim !== b.dim) return a.dim - b.dim;
            if (a.z !== b.z) return a.z - b.z;
            return a.x - b.x;
        });

        session.markEdited = function (rec) {
            if (!rec || !rec.key) return;
            const parsed = parseBedrockKey(rec.key);
            if (!parsed) return;
            const key = parsed.dim + ':' + parsed.x + ':' + parsed.z;
            let bucket = session.edited.get(key);
            if (!bucket) { bucket = new Map(); session.edited.set(key, bucket); }
            bucket.set(parsed.sub, rec.raw || rec.value);
        };

        session.build = function () { return buildJavaWorld(session); };
        return session;
    }

    function parseBedrockKey(bytes) {
        if (!bytes || bytes.length < 10) return null;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const x = view.getInt32(0, true);
        const z = view.getInt32(4, true);
        const dim = bytes.length >= 14 ? view.getInt32(8, true) : 0;
        const sub = (bytes[bytes.length - 1] << 24) >> 24;
        return { x: x, z: z, dim: dim, sub: sub };
    }

    function javaSeed(levelTag) {
        const data = BNBT.child(levelTag.v, 'Data');
        if (!data || data.t !== T.COMPOUND) return null;
        const gen = BNBT.child(data.v, 'WorldGenSettings');
        if (gen && gen.t === T.COMPOUND) {
            const s = BNBT.child(gen.v, 'seed');
            if (s && s.t === T.LONG) return s.v.toString();
        }
        const flat = BNBT.child(data.v, 'seed');
        if (flat && flat.t === T.LONG) return flat.v.toString();
        return null;
    }

    /* ---------------- 保存 ---------------- (---------------- save ----------------) */
    async function buildJavaWorld(session) {
        if (!session.edited.size) throw new Error('没有要写的改动');
        const outFiles = new Map();
        session.files.forEach(function (data, name) { outFiles.set(name, data); });
        const touchedRegions = new Set();

        /* group the touched chunks by the region file they came from */
        const perRegion = new Map();
        session.edited.forEach(function (bucket, key) {
            const info = session.regionOfKey.get(key);
            if (!info) return;
            let list = perRegion.get(info.file);
            if (!list) { list = []; perRegion.set(info.file, list); }
            list.push({ info: info, bucket: bucket });
        });

        for (const [fileName, list] of perRegion) {
            const store = session.regions.get(fileName);
            if (!store) continue;
            const entries = store.entries.map(function (e) {
                return { slot: e.slot, cx: e.cx, cz: e.cz, timestamp: e.timestamp, comp: e.comp, payload: e.payload };
            });
            const bySlot = new Map();
            entries.forEach(function (e) { bySlot.set(e.slot, e); });

            for (let i = 0; i < list.length; i++) {
                const item = list[i];
                const tag = item.info.tag;
                let holder = sectionHolder(tag);
                if (!holder) {
                    const created = { t: T.LIST, n: 'sections', v: { et: T.COMPOUND, items: [] } };
                    tag.v.push(created);
                    holder = { tag: created, nested: false };
                }
                const items = holder.tag.v.items;
                const indexOf = new Map();
                items.forEach(function (sec, idx) {
                    if (sec && sec.t === T.COMPOUND) indexOf.set(sectionAt(sec), idx);
                });
                /* 这个区块原来用什么写法，新段就跟着用什么写法 (Whatever style the chunk used originally, the new section follows) */
                const first = items.find(function (sec) { return sec && sec.t === T.COMPOUND; });
                const style = (!first || BNBT.child(first.v, 'block_states')) ? 'block_states' : 'legacy';
                item.bucket.forEach(function (bytes, sub) {
                    const fresh = toJavaSection(bytes, sub, style);
                    const at = indexOf.get(sub);
                    if (at === undefined) items.push(fresh);
                    else items[at] = fresh;
                });
                items.sort(function (a, b) { return sectionAt(a) - sectionAt(b); });

                const raw = BNBT.write(tag);
                const payload = await deflate(raw, 'deflate');
                const slotEntry = bySlot.get(item.info.slot);
                if (slotEntry) {
                    slotEntry.payload = payload;
                    slotEntry.comp = 2;
                }
            }
            /* keep the original chunk order: slot ascending */
            entries.sort(function (a, b) { return a.slot - b.slot; });
            outFiles.set(fileName, packRegion(entries));
            touchedRegions.add(fileName);
        }

        const base = (session.levelName || 'world').replace(/\.(zip|mcworld)$/i, '');
        const name = base + '-edited.zip';
        const bytes = Zip.pack(outFiles);
        return { name: name, bytes: bytes, regions: Array.from(touchedRegions) };
    }

    return {
        isJavaWorld: isJavaWorld,
        openJavaWorld: openJavaWorld,
        buildJavaWorld: buildJavaWorld,
        readRegion: readRegion,
        packRegion: packRegion,
        readChunkTag: readChunkTag,
        toBedrockSection: toBedrockSection,
        toJavaSection: toJavaSection,
        sectionHolder: sectionHolder,
        sectionPalette: sectionPalette,
        bitsFor: bitsFor,
        unpackLongs: unpackLongs,
        packLongs: packLongs,
        DIMS: DIMS,
    };
});