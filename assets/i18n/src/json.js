/* ================================================================
 * json.js -- handlers for the various JSON file types
 * Each handler mutates data in place and returns whether anything changed
 * ================================================================ */
(function (root) {
    'use strict';
    const NS = root.AddonI18n;
    const { looksLikeText, isEmptyText, sanitizeKeyPart, fileBaseOf, translateCommand } = NS;

    // ---------------------------------------------------------------
    // Generic field replacement
    // ---------------------------------------------------------------

    /**
     * Only accept fields holding a plain key-name string (item names, block names, interaction text, trade UI names, UI text, ...)
     * Support both "xxx" and {"value":"xxx"} forms
     */
    /* * Keys that are neither extracted nor filled in (items / blocks hidden from the creative menu, spawn eggs that never show) */
    function hideKeys(ctx, keys) {
        if (!ctx.hiddenKeys) ctx.hiddenKeys = new Set();
        for (const k of keys) if (k) ctx.hiddenKeys.add(k);
    }
    /* * Return the key itself when the field already holds a translation key */
    function keyOfField(container, field) {
        const v = container && container[field];
        const t = typeof v === 'string' ? v : (v && typeof v.value === 'string' ? v.value : '');
        return t && /^[\w.:\-]+$/.test(t.trim()) && /[.:]/.test(t) ? t.trim() : '';
    }

    function replaceKeyField(container, field, baseKey, ctx, meta) {
        if (!container || typeof container !== 'object') return false;
        const v = container[field];
        let text, set;
        if (typeof v === 'string') { text = v; set = k => { container[field] = k; }; }
        else if (v && typeof v === 'object' && typeof v.value === 'string') { text = v.value; set = k => { v.value = k; }; }
        else return false;
        if (isEmptyText(text)) return false;
        if (ctx.isKey(text)) { ctx.ref(text.trim(), meta.file); return false; }
        // References other keys ("%tile.x.name\n§7%potion.wither II\n§9Pack Name"): the game resolves the inner %keys,
        // so replacing the whole segment with a new key would break them. Replace only its own text with %newkey and keep the references.
        if (/(^|[^%])%[A-Za-z_][\w.:\-]*/.test(text)) {
            const REF = /%[A-Za-z_][\w.:\-]*/g;
            let out = '', last = 0, changed = false, n = 0;
            // Handle per line: each line's own text becomes its own key
            const seg = (piece) => {
                const lines = piece.split('\n');
                let pos = last;
                return lines.map((t, li) => {
                    const start = pos;
                    pos += t.length + 1;
                    const m = /^((?:\u00a7.|\s)*)([\s\S]*?)((?:\u00a7.|\s)*)$/.exec(t);
                    // A %newkey must be followed by whitespace / a newline or the end so the game can find the key boundary
                    const atEnd = start + t.length >= text.length || li < lines.length - 1;
                    if (!m || !/\p{L}{3,}/u.test(m[2]) || !looksLikeText(m[2], 'loose') || (!atEnd && !/^\s/.test(m[3]))) return t;
                    changed = true;
                    // The game stops at a colon when resolving %keys in text (%item.ntk:x.name.text resolves to item.ntk), so new key names must not contain colons
                    const want = (n++ ? `${baseKey}.text${n}` : `${baseKey}.text`);
                    const safe = want.replace(/:/g, '.');
                    const k = ctx.alloc(safe, m[2], meta);
                    if (safe !== want && ctx.knownKeys.has(want)) ctx.keyCopies.set(k, want);
                    return m[1] + '%' + k + m[3];
                }).join('\n');
            };
            for (const mm of text.matchAll(REF)) {
                let ref = mm[0].slice(1);
                // Previously generated %keys with colons (unreadable by the game): replace them with colon-free keys and copy each language's value over
                if (ref.includes(':') && ctx.knownKeys.has(ref) && /\.text\d*$/.test(ref)) {
                    const safe = ref.replace(/:/g, '.');
                    ctx.keyCopies.set(safe, ref);
                    ref = safe;
                    changed = true;
                }
                ctx.ref(ref, meta.file);
                const piece = text.slice(last, mm.index);
                out += seg(piece);
                out += '%' + ref;
                last = mm.index + mm[0].length;
            }
            out += seg(text.slice(last));
            if (changed) set(out);
            return changed;
        }
        if (!looksLikeText(text, 'loose')) return false;
        if (/[\r\n]/.test(text)) ctx.warn(`${meta.file}: "${field}" 含换行，已写成 \\n`);
        set(ctx.alloc(baseKey, text, meta));
        return true;
    }

    /* * Fields that support rawtext (NPC dialogue name / body / buttons) */
    function replaceRawtextField(container, field, baseKey, ctx, meta) {
        if (!container || typeof container !== 'object') return false;
        const v = container[field];
        if (typeof v === 'string') {
            if (isEmptyText(v)) return false;
            if (ctx.isKey(v)) {
                // A plain string holding a key name is not translated; emit rawtext.translate instead
                container[field] = { rawtext: [{ translate: v.trim() }] };
                ctx.ref(v.trim(), meta.file);
                return true;
            }
            const parts = ctx.rawParts(v, baseKey, meta);
            if (!parts) return false;
            container[field] = { rawtext: parts };
            return true;
        }
        if (v && typeof v === 'object' && Array.isArray(v.rawtext)) {
            return ctx.processRawMessage(v, baseKey, meta);
        }
        return false;
    }

    /* * Handle the "command" field (string or array) used by entity/item/block events */
    function scanCommandFields(obj, baseKey, ctx, file) {
        let changed = false;
        (function walk(node) {
            if (Array.isArray(node)) { node.forEach(walk); return; }
            if (!node || typeof node !== 'object') return;
            for (const [k, v] of Object.entries(node)) {
                if (k === 'command' || k === 'commands') {
                    if (typeof v === 'string') {
                        const r = translateCommand(v, ctx, baseKey, file);
                        if (r.changed) { node[k] = r.cmd; changed = true; }
                    } else if (Array.isArray(v)) {
                        v.forEach((c, i) => {
                            if (typeof c !== 'string') return;
                            const r = translateCommand(c, ctx, baseKey, file);
                            if (r.changed) { v[i] = r.cmd; changed = true; }
                        });
                    }
                } else {
                    walk(v);
                }
            }
        })(obj);
        return changed;
    }

    // ---------------------------------------------------------------
    // Items
    // ---------------------------------------------------------------

    function processItem(data, file, ctx, info) {
        const item = data['minecraft:item'];
        if (!item || typeof item !== 'object') return false;
        const id = item.description && item.description.identifier;
        if (!id) return false;
        const comps = item.components || {};
        const meta = { file, kind: 'item' };
        let changed = false;
        const hidden = isHiddenFromCreative(item.description);
        // Items hidden from the creative inventory (technical items, advancement icons, ...): names are not extracted by default and existing keys are not filled in.
        // Names carrying colour codes are still shown in hand ("§a§lHulk · §r§fCalm Down"), so they are extracted as usual.
        const writtenName = (() => { const dn = comps['minecraft:display_name']; const t = typeof dn === 'string' ? dn : dn && typeof dn.value === 'string' ? dn.value : ''; return t; })();
        const shownInHand = /§/.test(writtenName) && looksLikeText(writtenName.replace(/§./g, ''), 'loose');
        const skipName = hidden && !ctx.includeHiddenItems && !shownInHand;
        if (skipName) hideKeys(ctx, [`item.${id}.name`, `item.${id}`, `tile.${id}.name`, keyOfField(comps, 'minecraft:display_name')]);

        if (!skipName && replaceKeyField(comps, 'minecraft:display_name', `item.${id}.name`, ctx, meta)) changed = true;
        const ib = comps['minecraft:interact_button'];
        if (typeof ib === 'string' && ib !== 'true' && ib !== 'false') {
            if (replaceKeyField(comps, 'minecraft:interact_button', `item.${id}.interact_button`, ctx, meta)) changed = true;
        }
        if (scanCommandFields(item.events, `item.${id}.message`, ctx, file)) changed = true;

        const placer = comps['minecraft:block_placer'];
        const placesBlock = placer && typeof placer === 'object' && placer.replace_block_item && typeof placer.block === 'string' ? placer.block : (placer && typeof placer.block === 'object' && placer.replace_block_item && placer.block.name) || null;
        info.defs.items.push({ id, file, data, hasName: comps['minecraft:display_name'] != null, isDataDriven: !!item.components, hidden, placesBlock });
        return changed;
    }

    // ---------------------------------------------------------------
    // Blocks
    // ---------------------------------------------------------------

    function processBlock(data, file, ctx, info) {
        const block = data['minecraft:block'];
        if (!block || typeof block !== 'object') return false;
        const id = block.description && block.description.identifier;
        if (!id) return false;
        const meta = { file, kind: 'block' };
        let changed = false;
        const base = `tile.${id}.name`;
        const displayKey = keyOfField(block.components, 'minecraft:display_name');

        const hidden = isHiddenFromCreative(block.description);
        // A visible item stands in for the block in the creative menu (same ID, or block_placer + replace_block_item): names handled as usual
        const skipName = hidden && !ctx.includeHiddenItems && !(ctx.visibleItemBlocks && ctx.visibleItemBlocks.has(id));
        if (skipName) hideKeys(ctx, [base, `item.${id}.name`, `item.${id}`]);
        const handleComps = (comps, suffix) => {
            if (!comps || typeof comps !== 'object') return;
            if (skipName) hideKeys(ctx, [base + suffix, keyOfField(comps, 'minecraft:display_name')]);
            else if (replaceKeyField(comps, 'minecraft:display_name', base + suffix, ctx, meta)) changed = true;
            const ct = comps['minecraft:crafting_table'];
            if (ct && typeof ct === 'object') {
                if (replaceKeyField(ct, 'table_name', `tile.${id}.table_name${suffix}`, ctx, meta)) changed = true;
            }
        };
        handleComps(block.components, '');
        if (Array.isArray(block.permutations)) {
            block.permutations.forEach((p, i) => p && handleComps(p.components, `.perm_${i}`));
        }
        if (scanCommandFields(block.events, `tile.${id}.message`, ctx, file)) changed = true;

        const hasName = !!(block.components && block.components['minecraft:display_name']);
        info.defs.blocks.push({ id, file, hasName, hidden, displayKey });
        return changed;
    }

    // ---------------------------------------------------------------
    // Entities
    // ---------------------------------------------------------------

    function processEntity(data, file, ctx, info) {
        const entity = data['minecraft:entity'];
        if (!entity || typeof entity !== 'object') return false;
        const id = entity.description && entity.description.identifier;
        if (!id) return false;
        const meta = { file, kind: 'entity' };
        let changed = false;
        let interactN = 0;

        const handleComps = (comps, where) => {
            if (!comps || typeof comps !== 'object') return;

            // minecraft:interact -- the old format is an array, the new one is { interactions: [...] } or a single object
            const interact = comps['minecraft:interact'];
            let list = [];
            if (Array.isArray(interact)) list = interact;
            else if (interact && Array.isArray(interact.interactions)) list = interact.interactions;
            else if (interact && typeof interact === 'object') list = [interact];
            for (const it of list) {
                if (it && typeof it === 'object' && 'interact_text' in it) {
                    if (replaceKeyField(it, 'interact_text', `action.interact.${id}.${interactN++}`, ctx, { ...meta, scope: 'interact:' + id })) changed = true;
                }
            }

            for (const tt of ['minecraft:trade_table', 'minecraft:economy_trade_table']) {
                if (comps[tt] && typeof comps[tt] === 'object') {
                    if (replaceKeyField(comps[tt], 'display_name', `entity.${id}.trade_name`, ctx, { ...meta, scope: 'trade:' + id })) changed = true;
                }
            }

            // minecraft:boss.name: verified in game to accept translation keys (the boss bar renders the lang value)
            if (comps['minecraft:boss'] && typeof comps['minecraft:boss'] === 'object') {
                if (replaceKeyField(comps['minecraft:boss'], 'name', `entity.${id}.boss_name`, ctx, { ...meta, scope: 'boss:' + id })) changed = true;
            }
        };

        handleComps(entity.components, 'components');
        for (const [g, comps] of Object.entries(entity.component_groups || {})) handleComps(comps, `component_groups.${g}`);
        if (scanCommandFields(entity, `entity.${id}.message`, ctx, file)) changed = true;

        // Spawn eggs only show in the creative inventory when is_spawnable is true
        const spawnable = entity.description.is_spawnable === true;
        if (!spawnable && !ctx.includeHiddenItems) hideKeys(ctx, [`item.spawn_egg.entity.${id}.name`]);
        // Projectiles (arrows, snowballs, spell bolts, ...): players hardly ever see the name (only in death messages without an owner)
        const projectile = [entity.components, ...Object.values(entity.component_groups || {})].some(c => c && typeof c === 'object' && c['minecraft:projectile']);
        info.defs.entities.push({ id, file, spawnable, projectile });
        return changed;
    }

    // ---------------------------------------------------------------
    // NPC dialogue
    // ---------------------------------------------------------------

    function processDialogue(data, file, ctx) {
        const dlg = data['minecraft:npc_dialogue'];
        if (!dlg || !Array.isArray(dlg.scenes)) return false;
        let changed = false;
        const fileBase = fileBaseOf(file);

        const doCommands = (arr, baseKey) => {
            if (!Array.isArray(arr)) return;
            arr.forEach((c, i) => {
                if (typeof c !== 'string') return;
                const r = translateCommand(c, ctx, baseKey, file);
                if (r.changed) { arr[i] = r.cmd; changed = true; }
            });
        };

        for (const scene of dlg.scenes) {
            if (!scene || typeof scene !== 'object') continue;
            let tag = sanitizeKeyPart(scene.scene_tag || fileBase);
            // Scene labels are often pasted over and over and grow huge: truncate plus hash to avoid multi-thousand-character key names
            if (tag.length > 48) tag = `${tag.slice(0, 40)}_${NS.hash6 ? NS.hash6(tag) : tag.length}`;
            const base = `dialogue.${tag}`;
            const meta = { file, kind: 'dialogue', scope: 'dialogue' };
            if (replaceRawtextField(scene, 'npc_name', `${base}.npc_name`, ctx, meta)) changed = true;
            if (replaceRawtextField(scene, 'text', `${base}.text`, ctx, meta)) changed = true;
            (scene.buttons || []).forEach((btn, i) => {
                if (!btn || typeof btn !== 'object') return;
                if (replaceRawtextField(btn, 'name', `${base}.button_${i}`, ctx, meta)) changed = true;
                doCommands(btn.commands, `${base}.message`);
            });
            doCommands(scene.on_open_commands, `${base}.message`);
            doCommands(scene.on_close_commands, `${base}.message`);
        }
        return changed;
    }

    // ---------------------------------------------------------------
    // Behaviour-pack animations / animation controllers -- only handle command strings starting with /
    // ---------------------------------------------------------------

    function processAnimationCommands(data, file, ctx, kindPrefix) {
        let changed = false;
        const base = `${kindPrefix}.${fileBaseOf(file)}.message`;
        (function walk(node) {
            if (Array.isArray(node)) {
                node.forEach((v, i) => {
                    if (typeof v === 'string') {
                        if (!v.trim().startsWith('/')) return;
                        const r = translateCommand(v, ctx, base, file);
                        if (r.changed) { node[i] = r.cmd; changed = true; }
                    } else walk(v);
                });
                return;
            }
            if (!node || typeof node !== 'object') return;
            for (const [k, v] of Object.entries(node)) {
                if (typeof v === 'string') {
                    if (!v.trim().startsWith('/')) continue;
                    const r = translateCommand(v, ctx, base, file);
                    if (r.changed) { node[k] = r.cmd; changed = true; }
                } else walk(v);
            }
        })(data);
        return changed;
    }

    // ---------------------------------------------------------------
    // Loot tables / trade tables -- set_name / set_lore define a "custom name"
    // that the game does not localise; a key would be displayed verbatim, so only record it
    // ---------------------------------------------------------------

    // set_book_contents pages behave like written books in saves and accept {"rawtext":[{"translate":"key"}]} (max 256 chars per page)
    const BOOK_PAGE_MAX = 256;
    function reportLootNames(data, file, ctx) {
        let changed = false, book = 0;
        const fb = NS.sanitizeKeyPart(file.split('/').pop().replace(/\.json$/i, ''));
        const dir = file.toLowerCase().includes('trading/') ? 'trade' : 'loot';
        (function walk(node) {
            if (Array.isArray(node)) { node.forEach(walk); return; }
            if (!node || typeof node !== 'object') return;
            if (node.function === 'set_name' && typeof node.name === 'string') {
                ctx.report(file, 'set_name', node.name, '物品自定义名称不会被游戏翻译');
            } else if (node.function === 'set_lore' && Array.isArray(node.lore)) {
                node.lore.forEach(l => typeof l === 'string' && ctx.report(file, 'set_lore', l, '物品描述不会被游戏翻译'));
            } else if (node.function === 'set_book_contents') {
                book++;
                if (typeof node.title === 'string' && node.title.trim()) ctx.report(file, 'set_book_contents title', node.title, '成书标题暂不确定是否支持翻译键');
                if (Array.isArray(node.pages)) node.pages.forEach((pg, j) => {
                    if (typeof pg !== 'string' || !pg.trim() || !NS.hasLetters(NS.stripFormatting(pg))) return;
                    const meta = { file, kind: 'book', scope: dir };
                    const base = `${dir}.${fb}.book${book}.p${j + 1}`;
                    // Estimate the length after splitting by line first; if it overflows, use a single key for the page (avoids allocating unused keys)
                    const nLines = pg.split('\n').length;
                    const est = 16 + nLines * (base.length + 26) + (nLines - 1) * 14;
                    let parts = ctx.rawParts(pg, base, est > BOOK_PAGE_MAX - 10 ? { ...meta, noSplit: true } : meta);
                    if (!parts) return;
                    let raw = JSON.stringify({ rawtext: parts });
                    if (raw.length > BOOK_PAGE_MAX) {
                        // Too many lines and the split JSON gets too long: one key for the whole page (newlines written as \n in lang)
                        const one = ctx.rawParts(pg, base, { ...meta, noSplit: true });
                        raw = one ? JSON.stringify({ rawtext: one }) : raw;
                    }
                    if (raw.length > BOOK_PAGE_MAX) { ctx.report(file, `set_book_contents 第 ${j + 1} 页`, pg, '成书页面过长，无法改为翻译键'); return; }
                    node.pages[j] = raw;
                    changed = true;
                });
            }
            Object.values(node).forEach(walk);
        })(data);
        return changed;
    }

    // ---------------------------------------------------------------
    //  JSON UI
    // ---------------------------------------------------------------

    // Variables in vanilla templates that end up as displayed text
    const BUILTIN_TEXT_VARS = new Set([
        'text', 'button_text', 'title_text', 'label_text', 'toggle_label', 'option_label',
        'tab_text', 'dialog_title', 'header_text', 'description_text', 'slider_label',
        'place_holder_text', 'placeholder_text', 'dropdown_label', 'menu_title',
    ]);

    function varNameOf(key) {
        // "$foo|default" → foo
        return key.replace(/^\$/, '').split('|')[0];
    }

    /**
     * Pre-scan every UI file:
     * - which $variables are used as text and which appear in expressions / bindings
     * (variables used in expressions break comparisons once translated, e.g. the form title marker "$flag")
     * - which tags finally display each variable (to check "localize": false)
     * - top-level control index (to walk @template inheritance when looking up localize)
     * uiFiles: [{ path, data }]
     */
    const TTS_PROPS = /^(text_tts|tts|tts_name|tts_value_override|tts_control_header)$/;
    function collectUiVarUsage(uiFiles) {
        const textVars = new Set(BUILTIN_TEXT_VARS);
        const nonText = new Set();
        const bagVars = new Set();      // Variables put into property_bag ("#text1": "$slot_txt") and displayed by a binding: the game shows them verbatim and does not resolve keys
        const alias = [];          // [assigned variables, referenced variables]
        const consumers = new Map(); // Variable name -> [{ obj, key, ns, path }] (tags with "text": "$variable")
        const elements = new Map();  // "namespace.controlName" -> { obj, key, ns }

        for (const { path, data } of uiFiles) {
            if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
            const ns = typeof data.namespace === 'string' ? data.namespace : '';
            for (const [k, v] of Object.entries(data)) {
                if (k !== 'namespace' && v && typeof v === 'object' && !Array.isArray(v)) {
                    elements.set(`${ns}.${k.split('@')[0]}`, { obj: v, key: k, ns });
                }
            }
            (function walk(node, nodeKey) {
                if (Array.isArray(node)) { node.forEach(n => walk(n, nodeKey)); return; }
                if (!node || typeof node !== 'object') return;
                for (const [k, v] of Object.entries(node)) {
                    if (typeof v === 'string') {
                        const exact = /^\$([A-Za-z0-9_]+)$/.exec(v.trim());
                        if (exact) {
                            if (k === 'text') {
                                textVars.add(exact[1]);
                                if (!consumers.has(exact[1])) consumers.set(exact[1], []);
                                consumers.get(exact[1]).push({ obj: node, key: nodeKey, ns, path });
                            } else if (k.startsWith('$')) alias.push([varNameOf(k), exact[1]]);
                            else if (!TTS_PROPS.test(k)) { nonText.add(exact[1]); if (k.startsWith('#')) bagVars.add(exact[1]); }
                            continue;
                        }
                        const re = /\$([A-Za-z0-9_]+)/g;
                        let m;
                        while ((m = re.exec(v))) nonText.add(m[1]);
                    } else if (Array.isArray(v)) {
                        // controls: [{ "name@template": {...} }]
                        v.forEach(item => {
                            if (item && typeof item === 'object' && !Array.isArray(item)) {
                                const keys = Object.keys(item);
                                if (keys.length === 1 && item[keys[0]] && typeof item[keys[0]] === 'object') walk(item[keys[0]], keys[0]);
                                else walk(item, nodeKey);
                            }
                        });
                    } else {
                        walk(v, k);
                    }
                }
            })(data, '');
        }
        // Variable passthrough: "$a": "$b" -> the value assigned to $a is ultimately displayed by $b's tag
        let grew = true;
        while (grew) {
            grew = false;
            for (const [a, b] of alias) {
                if (textVars.has(a) && !textVars.has(b)) { textVars.add(b); grew = true; }
                const ca = consumers.get(a);
                if (ca) {
                    if (!consumers.has(b)) consumers.set(b, []);
                    const cb = consumers.get(b);
                    for (const c of ca) if (!cb.includes(c)) { cb.push(c); grew = true; }
                }
            }
        }
        return { textVars, nonText, consumers, elements, bagVars };
    }

    /**
     * Whether $name is used non-textually inside control obj (and the templates it inherits, and templates referenced by child controls):
     * in an expression / binding, or assigned to an attribute other than text. Variables only flow downwards, so only this subtree matters.
     * A branch where a child control reassigns $name does not count.
     */
    function varMisused(obj, key, ns, name, elements, seen = new Set()) {
        const sig = `${key}|${ns}|${name}`;
        if (seen.has(sig) || seen.size > 400) return false;
        seen.add(sig);
        const tplOf = (k, curNs) => {
            if (!k || !k.includes('@')) return null;
            const ref = k.split('@')[1];
            if (ref.startsWith('$')) return null;
            return elements && elements.get(ref.includes('.') ? ref : `${curNs}.${ref}`);
        };
        const re = new RegExp('\\$' + name + '(?![A-Za-z0-9_])');
        const visit = (node, curNs) => {
            if (Array.isArray(node)) return node.some(n => visit(n, curNs));
            if (!node || typeof node !== 'object') return false;
            for (const [k, v] of Object.entries(node)) {
                if (typeof v === 'string') {
                    if (!re.test(v)) continue;
                    const exact = v.trim() === '$' + name;
                    // "text_tts": "$c1": the same text for speech, translated by key just like text
                    if (exact && (k === 'text' || TTS_PROPS.test(k))) continue;
                    if (exact && k.startsWith('$')) {        // Passed through to another variable -> look at how that variable is used
                        if (varMisused(node, '', curNs, varNameOf(k), elements, seen)) return true;
                        continue;
                    }
                    return true;
                }
                if (Array.isArray(v)) {
                    for (const item of v) {
                        if (!item || typeof item !== 'object' || Array.isArray(item)) { if (visit(item, curNs)) return true; continue; }
                        const ks = Object.keys(item);
                        if (ks.length === 1 && item[ks[0]] && typeof item[ks[0]] === 'object' && !Array.isArray(item[ks[0]])) {
                            const ck = ks[0], child = item[ks[0]];
                            if (Object.keys(child).some(x => x.startsWith('$') && varNameOf(x) === name && !x.includes('|default'))) continue;
                            if (visit(child, curNs)) return true;
                            const t = tplOf(ck, curNs);
                            if (t && varMisused(t.obj, t.key, t.ns, name, elements, seen)) return true;
                        } else if (visit(item, curNs)) return true;
                    }
                    continue;
                }
                if (v && typeof v === 'object') {
                    if (k.startsWith('$')) { if (visit(v, curNs)) return true; continue; }
                    if (Object.keys(v).some(x => x.startsWith('$') && varNameOf(x) === name && !x.includes('|default'))) continue;
                    if (visit(v, curNs)) return true;
                    const t = tplOf(k, curNs);
                    if (t && varMisused(t.obj, t.key, t.ns, name, elements, seen)) return true;
                }
            }
            return false;
        };
        if (visit(obj, ns)) return true;
        const base = tplOf(key, ns);
        return !!(base && varMisused(base.obj, base.key, base.ns, name, elements, seen));
    }

    /* * Items / blocks hidden from the creative inventory (menu_category.category is none, or is_hidden_in_commands): mostly technical */
    function isHiddenFromCreative(desc) {
        const mc = desc && desc.menu_category;
        if (!mc || typeof mc !== 'object') return false;
        return String(mc.category || '').toLowerCase() === 'none' || mc.is_hidden_in_commands === true;
    }

    /* * Walk the "name@namespace.template" inheritance chain for localize; returns undefined when unset */
    function effectiveLocalize(obj, key, ns, elements, depth = 0) {
        if (obj && typeof obj.localize === 'boolean') return obj.localize;
        if (depth > 15 || !key || !key.includes('@') || !elements) return undefined;
        const ref = key.split('@')[1];
        const full = ref.includes('.') ? ref : `${ns}.${ref}`;
        const tpl = elements.get(full);
        if (!tpl) return undefined;
        return effectiveLocalize(tpl.obj, tpl.key, tpl.ns, elements, depth + 1);
    }

    function processUI(data, file, ctx, info) {
        const fileName = file.split('/').pop().toLowerCase();
        if (fileName === '_ui_defs.json') return false;
        const usage = info.uiVarUsage || { textVars: BUILTIN_TEXT_VARS, nonText: new Set(), consumers: new Map(), elements: new Map() };
        const dirty = info.uiDirty || (info.uiDirty = new Set());
        const ns = typeof data.namespace === 'string' ? data.namespace : '';
        const fileBase = fileBaseOf(file);
        let changed = false;

        const okText = (v) => {
            if (typeof v !== 'string' || isEmptyText(v)) return false;
            const t = v.trim();
            if (/^[#$@]/.test(t)) return false;              // Bindings / variable references
            if (/\$[A-Za-z_]|#[A-Za-z_]/.test(t)) return false; // Expressions that contain references
            if (/^\(.*\)$/s.test(t)) return false;           // Expression
            if (/^\|.*\|$/.test(t)) return false;            // |TOKEN| style markers
            if (!NS.hasCJK(t) && (NS.stripFormatting(t).match(/\p{L}/gu) || []).length < 2) return false; // A single letter such as "X"
            if (ctx.isKey(t)) { ctx.ref(t, file); return false; }
            return looksLikeText(t, 'loose');
        };

        // If the tag showing this text has "localize": false the key is displayed verbatim -> flip it to true
        const ensureLocalized = (obj, key, objNs, path) => {
            if (effectiveLocalize(obj, key, objNs, usage.elements) === false) {
                obj.localize = true;
                dirty.add(path);
                info.localizeFlips = (info.localizeFlips || 0) + 1;
            }
        };

        (function walk(node, ctrl, nodeKey) {
            if (Array.isArray(node)) { node.forEach(n => walk(n, ctrl, nodeKey)); return; }
            if (!node || typeof node !== 'object') return;
            for (const [k, v] of Object.entries(node)) {
                if (typeof v === 'string') {
                    // "#hover_text": "Upgrade Accessory Bag to Unlock" in property_bag: the hover tooltip tag does not translate it,
                    // so a key would show up verbatim -> keep the original and list it as needing human translation
                    if (/^#\w*(hover_text|tooltip|tooltip_text)$/.test(k) && okText(v)) {
                        ctx.report(file, `${ctrl} ${k}`, v, '界面悬停提示只显示纯文字，不支持翻译键');
                        continue;
                    }
                    if (k === 'text' && okText(v)) {
                        node[k] = ctx.alloc(`ui.${fileBase}.${ctrl}`, v, { file, kind: 'ui', scope: 'ui' });
                        ensureLocalized(node, nodeKey, ns, file);
                        changed = true;
                    } else if (k.startsWith('$')) {
                        const name = varNameOf(k);
                        // Only look at how the variable is used inside this control (and its template); same-named variables elsewhere do not matter here
                        const misused = usage.elements && usage.elements.size
                            ? varMisused(node, nodeKey, ns, name, usage.elements)
                            : usage.nonText.has(name);
                        if (usage.textVars.has(name) && !misused && okText(v)) {
                            node[k] = ctx.alloc(`ui.${fileBase}.${ctrl}.${name}`, v, { file, kind: 'ui', scope: 'ui' });
                            for (const c of usage.consumers.get(name) || []) ensureLocalized(c.obj, c.key, c.ns, c.path);
                            changed = true;
                        } else if (usage.bagVars && usage.bagVars.has(name) && okText(v)) {
                            // e.g. "$slot_txt": "§eFace Slot" -> property_bag "#text1" -> tooltip: only the original can be changed, list it as needing human translation
                            ctx.report(file, `${ctrl} ${k}`, v, '界面悬停提示只显示纯文字，不支持翻译键');
                        }
                    }
                } else {
                    // Control name: "my_label@common.label" -> my_label
                    const isCtrl = v && typeof v === 'object' && !Array.isArray(v) && k !== 'variables' && !k.startsWith('$');
                    walk(v, isCtrl ? sanitizeKeyPart(k.split('@')[0]) : ctrl, isCtrl ? k : nodeKey);
                }
            }
        })(data, 'root', '');
        return changed;
    }

    // ---------------------------------------------------------------
    // manifest -- pack.name / pack.description are written into the pack's own texts
    // ---------------------------------------------------------------

    function processManifest(data, file, ctx, info) {
        const header = data && data.header;
        if (!header || typeof header !== 'object') return false;
        let changed = false;
        for (const [field, key] of [['name', 'pack.name'], ['description', 'pack.description']]) {
            const v = header[field];
            if (typeof v !== 'string' || isEmptyText(v)) continue;
            if (v === key || ctx.isKey(v)) continue;
            ctx.setPackEntry(info.packRoot, key, v);
            // Names / descriptions written directly in the manifest are what the game shows; same-named old lang keys follow the manifest
            if (!ctx.manifestHard) ctx.manifestHard = new Set();
            ctx.manifestHard.add(`${info.packRoot}\u0000${key}`);
            header[field] = key;
            changed = true;
        }
        // Pack settings (the "settings" screen of the resource-pack page): text accepts translation keys from this pack's texts
        if (Array.isArray(data.settings)) {
            const toKey = (obj, key) => {
                const v = obj && obj.text;
                if (typeof v !== 'string' || isEmptyText(v) || ctx.isKey(v) || !looksLikeText(v, 'loose')) return;
                ctx.setPackEntry(info.packRoot, key, v);
                obj.text = key;
                changed = true;
            };
            data.settings.forEach((st, i) => {
                if (!st || typeof st !== 'object') return;
                const id = NS.sanitizeKeyPart(String(st.name || '').replace(/^[^:]*:/, '') || String(i));
                toKey(st, `pack.settings.${id}`);
                if (Array.isArray(st.options)) st.options.forEach((o, j) => o && toKey(o, `pack.settings.${id}.${NS.sanitizeKeyPart(String(o.name || j))}`));
            });
        }
        // Sub-pack names: the game does not accept translation keys -> list them as needing manual work
        if (Array.isArray(data.subpacks)) data.subpacks.forEach(sp => sp && typeof sp.name === 'string' && ctx.report(file, `子包名称（${sp.folder_name || ''}）`, sp.name, '子包名称不支持翻译键，只能直接改成目标语言'));
        return changed;
    }

    function reportSplashes(data, file, ctx) {
        if (data && Array.isArray(data.splashes)) {
            data.splashes.forEach(s => typeof s === 'string' && ctx.report(file, 'splashes', s, '标题画面闪烁文字不支持翻译键'));
        }
        return false;
    }

    Object.assign(NS, {
        replaceKeyField, replaceRawtextField, scanCommandFields,
        processItem, processBlock, processEntity, processDialogue,
        processAnimationCommands, reportLootNames, collectUiVarUsage, processUI,
        processManifest, reportSplashes,
    });
})(typeof globalThis !== 'undefined' ? globalThis : this);
