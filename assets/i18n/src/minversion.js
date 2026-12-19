/*
 * Minimum supported game version estimation
 *
 * Add-on: take the highest of the following
 * - the manifest's min_engine_version (author-supplied, often too low, for reference only)
 * - script API: the @minecraft/server module version -> the game version that first shipped it (official mapping)
 * With -beta versions the "beta APIs" experiment must be enabled and only the matching game version can run it
 * - format_version of items / blocks / entities files: the game does not load files newer than itself
 * Saves: MinimumCompatibleClientVersion in level.dat (written by the game, the most accurate source)
 */
(function (NS) {
    'use strict';

    // @minecraft/server stable version -> game version
    // 1.0.0 to 1.17.0 come from the official Script Versioning docs; later ones increment by one per stable release,
    // cross-checked against the rc / beta tags in the docs (2.2.0-beta.1.21.100-preview, 2.12.0-beta.1.26.60-preview, ...)
    const SERVER_STABLE = [
        ['1.0.0', '1.19.70'], ['1.1.0', '1.19.80'], ['1.2.0', '1.20.0'], ['1.3.0', '1.20.10'], ['1.4.0', '1.20.20'],
        ['1.5.0', '1.20.30'], ['1.6.0', '1.20.40'], ['1.7.0', '1.20.50'], ['1.8.0', '1.20.60'], ['1.9.0', '1.20.70'],
        ['1.10.0', '1.20.80'], ['1.11.0', '1.21.0'], ['1.12.0', '1.21.10'], ['1.13.0', '1.21.20'], ['1.14.0', '1.21.30'],
        ['1.15.0', '1.21.40'], ['1.16.0', '1.21.50'], ['1.17.0', '1.21.60'], ['1.18.0', '1.21.70'], ['1.19.0', '1.21.80'],
        ['2.0.0', '1.21.90'], ['2.1.0', '1.21.100'], ['2.2.0', '1.21.110'], ['2.3.0', '1.21.120'], ['2.4.0', '1.21.130'],
        ['2.5.0', '1.26.0'], ['2.6.0', '1.26.10'], ['2.7.0', '1.26.20'], ['2.8.0', '1.26.30'], ['2.9.0', '1.26.40'],
        ['2.10.0', '1.26.50'], ['2.11.0', '1.26.60'], ['2.12.0', '1.26.70'],
    ].map(([m, g]) => [parse(m), parse(g)]);

    function parse(v) {
        if (Array.isArray(v)) return v.map(n => Number(n) || 0).slice(0, 3).concat([0, 0, 0]).slice(0, 3);
        const m = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(String(v || '').trim());
        return m ? [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)] : null;
    }
    function cmp(a, b) {
        // New-style numbers such as 26.10 are normalised to 1.26.10 before comparing
        const n = (v) => (v[0] >= 26 && v[0] < 100) ? [1, v[0], v[1]] : v;
        a = n(a); b = n(b);
        for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
        return 0;
    }
    /* * Display: 1.26.10 -> 26.10; 1.21.90 -> 1.21.90 */
    function label(v) {
        if (!v) return '';
        if (v[0] === 1 && v[1] >= 26) return `${v[1]}.${v[2]}`;
        return v.join('.');
    }

    /* * Script module dependency -> { game, beta, newer } */
    function serverModuleGame(version) {
        const s = String(version || '').trim();
        const mv = parse(s);
        if (!mv) return null;
        const beta = /-beta/i.test(s);
        const idx = SERVER_STABLE.findIndex(([m]) => cmp(m, mv) === 0);
        if (!beta) {
            if (idx >= 0) return { game: SERVER_STABLE[idx][1] };
            // Not in the table: newer than the newest entry -> at least past the newest known version; an older minor picks the highest entry not above it
            const last = SERVER_STABLE[SERVER_STABLE.length - 1];
            if (cmp(mv, last[0]) > 0) return { game: last[1], newer: true };
            let best = null;
            for (const [m, g] of SERVER_STABLE) if (cmp(m, mv) <= 0) best = g;
            return best ? { game: best } : null;
        }
        // X.Y.0-beta ships in the game version released as X.(Y-1).0 (2.0.0-beta -> 1.19.0 -> 1.21.80)
        let prev = null;
        for (const [m, g] of SERVER_STABLE) if (cmp(m, mv) < 0) prev = g;
        if (!prev) return null;
        const last = SERVER_STABLE[SERVER_STABLE.length - 1];
        // A beta newer than "latest stable + 1": no matching game version in the table yet
        const next = [last[0][0], last[0][1] + 1, 0];
        return { game: prev, beta: true, newer: cmp(mv, next) > 0 };
    }

    /**
     * @param {{manifests: {path:string, manifest:object}[], formats: {file:string, version:string}[]}} input
     * @returns {{version:number[], label:string, basis:object[], beta:object|null}|null}
     */
    function estimateAddon({ manifests, formats }) {
        const basis = [];
        let best = null, beta = null;
        const bump = (v, b) => { basis.push(b); if (v && (!best || cmp(v, best) > 0)) best = v; };
        // min_engine_version: take the highest one
        let eng = null, engFile = '';
        for (const { path, manifest } of manifests) {
            const v = manifest && manifest.header && parse(manifest.header.min_engine_version);
            if (v && (!eng || cmp(v, eng) > 0)) { eng = v; engFile = path; }
        }
        if (eng) bump(eng, { k: 'engine', v: label(eng), file: engFile });
        // Script API
        let scr = null, scrMod = '', scrNewer = false;
        for (const { path, manifest } of manifests) {
            for (const d of (manifest && manifest.dependencies) || []) {
                if (!d || d.module_name !== '@minecraft/server') continue;
                const r = serverModuleGame(d.version);
                if (!r) continue;
                if (r.beta && !r.newer) { if (!beta || cmp(r.game, beta.game) > 0) beta = { game: r.game, mod: `@minecraft/server ${d.version}`, file: path }; continue; }
                if (!scr || cmp(r.game, scr) > 0) { scr = r.game; scrMod = `@minecraft/server ${d.version}`; scrNewer = !!r.newer; }
            }
        }
        if (scr) bump(scr, { k: scrNewer ? 'newer' : 'script', v: label(scr), mod: scrMod });
        if (beta) bump(beta.game, { k: 'beta', v: label(beta.game), mod: beta.mod });
        // format_version
        let fmt = null, fmtFile = '';
        for (const { file, version } of formats) {
            const v = parse(version);
            if (v && (!fmt || cmp(v, fmt) > 0)) { fmt = v; fmtFile = file; }
        }
        if (fmt) bump(fmt, { k: 'format', v: label(fmt), file: fmtFile });
        if (!best) return null;
        return { version: best, label: label(best), basis, beta: beta ? { label: label(beta.game), mod: beta.mod } : null };
    }

    /**
     * Possible upper bound: look for patterns known to break in newer versions (advisory only)
     * @param {{manifests:{path:string,manifest:object}[], files:{file:string, kind:string, data:object}[]}} input
     * @returns {{v:number[], label:string, why:string, files:string[]}[]}
     */
    function checkCeiling({ manifests, files }) {
        const out = [];
        const add = (game, why, file) => {
            const v = parse(game);
            let e = out.find(x => x.why === why);
            if (!e) { e = { v, label: label(v), why, files: [] }; out.push(e); }
            if (file && !e.files.includes(file)) e.files.push(file);
        };
        // 1. Old script module names (mojang-minecraft, ...) were renamed to @minecraft/server and are no longer recognised
        for (const { path, manifest } of manifests) {
            for (const d of (manifest && manifest.dependencies) || []) {
                if (d && typeof d.module_name === 'string' && /^mojang-(minecraft|gametest|minecraft-ui|minecraft-server-admin|net)$/.test(d.module_name)) add('1.19.70', `旧脚本模块名 ${d.module_name}（已改名为 @minecraft/*）`, path);
            }
            for (const m of (manifest && manifest.modules) || []) {
                if (m && m.type === 'client_data') add('1.16.200', '早期实验性脚本（client_data / server scripts，已移除）', path);
            }
        }
        // 2. Holiday Creator Features: block / item events and on_* event components
        const hasOnEvent = (o, d = 0) => {
            if (!o || typeof o !== 'object' || d > 4) return false;
            for (const [k, v] of Object.entries(o)) {
                if (/^on_[a-z_]+$/.test(k) && v && typeof v === 'object' && typeof v.event === 'string') return true;
                if (hasOnEvent(v, d + 1)) return true;
            }
            return false;
        };
        for (const { file, kind, data } of files) {
            if (kind === 'block' || kind === 'item') {
                const root = data && data[kind === 'block' ? 'minecraft:block' : 'minecraft:item'];
                if (!root || typeof root !== 'object') continue;
                const comps = root.components || {};
                const hcf = (root.events && typeof root.events === 'object' && Object.keys(root.events).length)
                    || Object.keys(comps).some(k => /^minecraft:on_/.test(k))
                    || ['minecraft:unit_cube', 'minecraft:block_light_absorption', 'minecraft:breakonpush', 'minecraft:immovable', 'minecraft:onlypistonpush', 'minecraft:preventsjumping', 'minecraft:rotation', 'minecraft:creative_category'].some(k => k in comps)
                    || hasOnEvent(comps);
                if (hcf) add('1.21.20', '依赖已移除的“假日创作者功能”实验：方块 / 物品的 events、on_* 事件不再触发', file);
            } else if (kind === 'biome') {
                const fv = parse(data && data.format_version);
                if (fv && cmp(fv, [1, 21, 110]) < 0) add('1.21.110', `服务端生物群系 format_version ${data.format_version}（1.21.110 起要求 1.21.110 或更高）`, file);
            }
        }
        return out.sort((a, b) => cmp(a.v, b.v));
    }

    /* * level.dat root compound -> { version, label, lastOpened } */
    function estimateWorld(levelCompound) {
        const NBT = NS.NBT;
        const listOf = (name) => {
            const c = NBT.child(levelCompound, name);
            if (!c || !c.v || !Array.isArray(c.v.items)) return null;
            const nums = c.v.items.map(Number).filter(n => Number.isFinite(n));
            return nums.length >= 3 ? nums.slice(0, 3) : null;
        };
        const min = listOf('MinimumCompatibleClientVersion');
        const last = listOf('lastOpenedWithVersion');
        if (!min && !last) return null;
        const v = min || last;
        return { version: v, label: label(v), basis: [{ k: min ? 'world' : 'worldLast', v: label(v) }], lastOpened: last ? label(last) : '' };
    }

    /* * Merge: when the save's own pack requires more than the save itself, add a supporting note */
    function mergeWorld(world, packs) {
        if (!world) return packs;
        if (!packs) return world;
        if (!packs.version) return { ...world, ceiling: packs.ceiling };
        const out = { ...world, basis: [...world.basis], beta: packs.beta, ceiling: packs.ceiling };
        out.basis.push({ k: 'packs', v: packs.label });
        if (cmp(packs.version, world.version) > 0) { out.version = packs.version; out.label = packs.label; }
        return out;
    }

    /* * Explanatory lines used in the log */
    function describe(mv, packVersions) {
        const lines = [];
        // Write just "behaviour pack / resource pack" when there is a single pack of that kind; include the pack name when there are several
        const count = {};
        for (const p of packVersions || []) count[p.type] = (count[p.type] || 0) + 1;
        const multi = Object.values(count).some(n => n > 1);
        for (const p of packVersions || []) {
            const kind = p.type === 'BP' ? '行为包' : p.type === 'RP' ? '资源包' : '包';
            lines.push(`[版本] ${kind}${multi ? ' ' + (p.name || p.root || '(根目录)') : ''}：manifest 版本号 ${p.version || '未填写'}`);
        }
        if (mv && mv.version) {
            const why = mv.basis.map(b => b.k === 'engine' ? `min_engine_version ${b.v}` : b.k === 'format' ? `format_version 最高 ${b.v}（${b.file}）`
                : b.k === 'world' ? `level.dat MinimumCompatibleClientVersion ${b.v}` : b.k === 'worldLast' ? `level.dat lastOpenedWithVersion ${b.v}`
                : b.k === 'packs' ? `存档自带包 ${b.v}` : b.k === 'beta' ? `测试版 API ${b.mod} → 仅 ${b.v}` : `${b.mod} → ${b.v}${b.k === 'newer' ? ' 以上' : ''}`).join('；');
            lines.push(`[版本] 最低可用版本：${mv.label}（${why}${mv.lastOpened ? `；上次用 ${mv.lastOpened} 打开` : ''}）`);
            if (mv.beta) lines.push(`[版本] ⚠ 使用了测试版脚本 API ${mv.beta.mod}：只能在 ${mv.beta.label} 开启“测试版 API”实验性玩法后运行`);
        }
        for (const c of (mv && mv.ceiling) || []) {
            const f = c.files.slice(0, 3).join('、') + (c.files.length > 3 ? ` 等 ${c.files.length} 个文件` : '');
            lines.push(`[版本] ⚠ 可能的版本上限：${c.label} 起失效——${c.why}${f ? `：${f}` : ''}`);
        }
        return lines;
    }

    NS.MinVersion = { describe, parse, cmp, label, serverModuleGame, estimateAddon, estimateWorld, mergeWorld, checkCeiling, SERVER_STABLE };
})(globalThis.AddonI18n = globalThis.AddonI18n || {});
