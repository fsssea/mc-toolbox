/* ================================================================
 * commands.js -- command text handling
 * title  <target> title|subtitle|actionbar <text>  ->  titleraw ... {"rawtext":[{"translate":...}]}
 * tellraw / titleraw JSON                     ->  text nodes become translate (with/score/selector preserved)
 * say / tell / msg / w      ->  converted to tellraw / titleraw per the option (tellraw by default)
 * me / scoreboard display names    ->  cannot be localised, only recorded in the report
 * ================================================================ */
(function (root) {
    'use strict';
    const NS = root.AddonI18n;

    /* * Read one command target starting at i (selector / quoted name / plain name) and return the end position */
    function readTarget(s, i) {
        if (s[i] === '@') {
            i++;
            while (i < s.length && /[A-Za-z_]/.test(s[i])) i++;
            let j = i;
            while (j < s.length && /\s/.test(s[j])) j++;
            if (s[j] === '[') {
                i = j;
                let depth = 0, inStr = false;
                for (; i < s.length; i++) {
                    const c = s[i];
                    if (inStr) {
                        if (c === '\\') { i++; continue; }
                        if (c === '"') inStr = false;
                        continue;
                    }
                    if (c === '"') inStr = true;
                    else if (c === '[' || c === '{') depth++;
                    else if (c === ']' || c === '}') {
                        depth--;
                        if (depth === 0) { i++; break; }
                    }
                }
            }
            return i;
        }
        if (s[i] === '"') {
            i++;
            while (i < s.length && s[i] !== '"') { if (s[i] === '\\') i++; i++; }
            return i + 1;
        }
        while (i < s.length && !/\s/.test(s[i])) i++;
        return i;
    }

    function skipWs(s, i) {
        while (i < s.length && /\s/.test(s[i])) i++;
        return i;
    }

    function readWord(s, i) {
        const st = i;
        while (i < s.length && !/\s/.test(s[i])) i++;
        return [s.substring(st, i), i];
    }

    /* * Find where the actually executed command starts (skipping the leading / and execute ... run) */
    function findCommandStart(cmd) {
        let i = skipWs(cmd, 0);
        if (cmd[i] === '/') i++;
        for (let guard = 0; guard < 20; guard++) {
            const [w] = readWord(cmd, i);
            if (w.toLowerCase() !== 'execute') return i;
            // Locate run inside execute (skipping selector brackets and quotes)
            let depth = 0, inStr = false, found = -1;
            for (let j = i + 7; j < cmd.length; j++) {
                const c = cmd[j];
                if (inStr) { if (c === '\\') j++; else if (c === '"') inStr = false; continue; }
                if (c === '"') { inStr = true; continue; }
                if (c === '[' || c === '{') depth++;
                else if (c === ']' || c === '}') depth--;
                else if (depth === 0 && /\s/.test(cmd[j - 1] || ' ') && cmd.startsWith('run', j) && /\s/.test(cmd[j + 3] || '')) {
                    found = j + 3;
                    break;
                }
            }
            if (found < 0) return -1;
            i = skipWs(cmd, found);
            if (cmd[i] === '/') i++;
        }
        return -1;
    }

    function markForJson(text) {
        // Placeholders moved from plain text into a JSON string need JSON escaping
        return text.replace(/(\d+)/g, '$1');
    }


    /**
     * say text -> tellraw / titleraw.
     * - Selectors in the message (@p, @a[...]) stay selectors and become %1$s ... translation arguments
     * - tellraw keeps the "[sender] " prefix from say; the sender defaults to the executor @s, command blocks pass their own name
     */
    // Selectors inside a message (the text of say / title substitutes the entity name): "@s, get up!", "@p[r=5]"; a@pack style e-mail addresses do not count
    const SEL_RE = /@(?:[aeprsvn](?![\w])(?:\[[^\]]*\])?|initiator\b)/g;

    function convertSay(text, target, mode, ctx, baseKey, meta, sender, isMe) {
        const sels = [];
        const value = text.replace(/%/g, '%%').replace(SEL_RE, (m) => { sels.push({ selector: m }); return `%${sels.length}$s`; });
        const literal = value.replace(/%\d+\$s/g, ' ');
        if (!NS.looksLikeText(literal) && !NS.isShownText(literal)) return null;
        const finalValue = sels.length ? value : text;
        const key = ctx.alloc(baseKey, finalValue, meta);
        const node = sels.length ? { translate: key, with: { rawtext: sels } } : { translate: key };
        const who = (typeof sender === 'function' ? sender() : sender) || { selector: '@s' };
        if (mode === 'tellraw') {
            // The /me format is "* sender message"
            const head = isMe ? [{ text: '* ' }, who, { text: ' ' }] : [{ text: '[' }, who, { text: '] ' }];
            return `tellraw ${target} ${JSON.stringify({ rawtext: [...head, node] })}`;
        }
        const sub = mode === 'actionbar' ? 'actionbar' : 'title';
        return `titleraw ${target} ${sub} ${JSON.stringify({ rawtext: [node] })}`;
    }

    /**
     * Process a single command.
     * @returns {{cmd: string, changed: boolean}}
     */
    function translateCommand(cmd, ctx, baseKey, file, opts = {}) {
        if (typeof cmd !== 'string' || !cmd.trim()) return { cmd, changed: false };
        const start = findCommandStart(cmd);
        if (start < 0) return { cmd, changed: false };

        const prefix = cmd.substring(0, start);
        const [kwRaw, afterKw] = readWord(cmd, start);
        const kw = kwRaw.toLowerCase();
        const meta = { file, kind: 'command', scope: 'command', punct: true };   // All text inside a command is shown to players, so things like "???", "Spawnpoint_Save" are translated too

        if (kw === 'title') {
            const tStart = skipWs(cmd, afterKw);
            const tEnd = readTarget(cmd, tStart);
            const sStart = skipWs(cmd, tEnd);
            const [sub, sEnd] = readWord(cmd, sStart);
            if (!['title', 'subtitle', 'actionbar'].includes(sub.toLowerCase())) return { cmd, changed: false };
            const textStart = skipWs(cmd, sEnd);
            const text = cmd.substring(textStart).replace(/\s+$/, '');
            if (!text || text.startsWith('{')) return { cmd, changed: false };
            // title text, like say, substitutes selectors with entity names: @s and friends become selector arguments and must not be hard-coded into lang
            SEL_RE.lastIndex = 0;
            if (SEL_RE.test(text)) {
                SEL_RE.lastIndex = 0;
                const r = convertSay(text, cmd.substring(tStart, tEnd), sub.toLowerCase() === 'actionbar' ? 'actionbar' : 'title', ctx, baseKey, meta);
                if (!r) return { cmd, changed: false };
                return { cmd: prefix + (sub.toLowerCase() === 'subtitle' ? r.replace(/^titleraw (\S+(?:\[[^\]]*\])?) title /, 'titleraw $1 subtitle ') : r), changed: true };
            }
            const parts = ctx.rawParts(markForJson(text), baseKey, meta);
            if (!parts) return { cmd, changed: false };
            const out = `${prefix}titleraw ${cmd.substring(tStart, tEnd)} ${sub} ${JSON.stringify({ rawtext: parts })}`;
            return { cmd: out, changed: true };
        }

        if (kw === 'tellraw' || kw === 'titleraw') {
            const tStart = skipWs(cmd, afterKw);
            const tEnd = readTarget(cmd, tStart);
            let jsonStart = skipWs(cmd, tEnd);
            let head = cmd.substring(0, jsonStart);
            if (kw === 'titleraw') {
                const [sub, sEnd] = readWord(cmd, jsonStart);
                if (!['title', 'subtitle', 'actionbar'].includes(sub.toLowerCase())) return { cmd, changed: false };
                jsonStart = skipWs(cmd, sEnd);
                head = cmd.substring(0, jsonStart);
            }
            const jsonText = cmd.substring(jsonStart).trim();
            let data;
            try { data = JSON.parse(jsonText); } catch (e) { data = undefined; }
            if (data && typeof data === 'object') {
                // The legacy tellraw produced from /say: [{"text":"["},{"text":"sender"},{"text":"] "},...] -> the sender uses the world.sender key (shared by identical names)
                let senderChanged = false;
                const rt = data.rawtext;
                if (Array.isArray(rt) && rt.length >= 4 && rt[0] && rt[0].text === '[' && rt[2] && rt[2].text === '] ' && rt[1] && Object.keys(rt[1]).length === 1
                    && typeof rt[1].text === 'string' && rt[1].text !== '@' && NS.hasLetters(NS.stripFormatting(rt[1].text)) && /\.command\.[^.]+$/.test(baseKey)) {
                    rt[1] = { translate: ctx.alloc(baseKey.replace(/\.command\.[^.]+$/, '.sender'), rt[1].text, meta) };
                    senderChanged = true;
                }
                if (!ctx.processRawMessage(data, baseKey, meta) && !senderChanged) return { cmd, changed: false };
                return { cmd: head + JSON.stringify(data), changed: true };
            }
            // Invalid JSON (a template literal that splits the structure, say) -> only replace complete "text":"..." literals
            let changed = false;
            const replaced = jsonText.replace(/"text"\s*:\s*"((?:[^"\\]|\\.)*)"/g, (all, raw) => {
                let value;
                try { value = JSON.parse(`"${raw}"`); } catch (e) { return all; }
                if (/[-]/.test(value)) return all;
                const parts = ctx.rawParts(value, baseKey, meta);
                if (!parts || parts.length !== 1 || !parts[0].translate) return all;
                changed = true;
                return `"translate":${JSON.stringify(parts[0].translate)}`;
            });
            return changed ? { cmd: head + replaced, changed: true } : { cmd, changed: false };
        }

        // ---- say / tell / msg / w: convert to tellraw / titleraw per the option, otherwise only record ----
        if (kw === 'say' || kw === 'me' || kw === 'tell' || kw === 'msg' || kw === 'w') {
            const isTell = kw !== 'say' && kw !== 'me';
            const tStart = skipWs(cmd, afterKw);
            const tEnd = isTell ? readTarget(cmd, tStart) : tStart;
            const target = isTell ? cmd.substring(tStart, tEnd) : '@a';
            const text = cmd.substring(skipWs(cmd, tEnd)).replace(/\s+$/, '');
            const mode = ctx.sayMode || 'keep';
            const conv = mode !== 'keep' ? convertSay(text, target, mode, ctx, baseKey, meta, opts.sender, kw === 'me') : null;
            if (conv) return { cmd: prefix + conv, changed: true };
            if (NS.looksLikeText(text) || NS.isShownText(text)) ctx.report(file, `/${kw}`, text, `${kw} 命令不支持翻译键（可在选项中设置转换为 tellraw / titleraw）`);
            return { cmd, changed: false };
        }
        if (kw === 'scoreboard') {
            const m = /^scoreboard\s+objectives\s+add\s+\S+\s+\S+\s+(.+)$/i.exec(cmd.substring(start));
            if (m && NS.looksLikeText(m[1])) ctx.report(file, '/scoreboard objectives add', m[1].replace(/^"|"$/g, ''), '计分板显示名不支持翻译键');
        }
        return { cmd, changed: false };
    }

    /* * Rough check for whether a string looks like a command (for strings inside animations and scripts) */
    // Case sensitive: player text usually starts with a capital letter or is Chinese, so false positives are rare
    const STRONG_COMMANDS = /^\/?(execute|title|titleraw|tellraw|say|scoreboard|effect|tp|teleport|summon|playsound|particle|setblock|structure|gamemode|gamerule|replaceitem|enchant|xp|stopsound|playanimation|scriptevent|tickingarea|inputpermission|spawnpoint|dialogue|camerashake|testfor|clone|weather|difficulty)\s+\S/;
    // These words are common English words too, so they only count with a leading / or a following selector
    const WEAK_COMMANDS = /^(?:\/(say|tell|msg|w|me|tag|give|clear|kill|fill|function|event|camera|damage|ride|loot|music|fog|hud|time|list|op|kick|schedule|place)\s|(tell|msg|w|tag|give|clear|kill|event|camera|damage|ride|loot)\s+[@"])/;

    // All command names (lowercase). A following coordinate / number / selector / namespaced ID makes it a command
    const ALL_COMMANDS = /^\/?(execute|title|titleraw|tellraw|say|tell|msg|w|me|scoreboard|tag|give|clear|effect|tp|teleport|summon|kill|function|playsound|particle|setblock|fill|clone|structure|gamemode|gamerule|event|dialogue|camera|camerashake|replaceitem|enchant|xp|weather|time|difficulty|spawnpoint|setworldspawn|inputpermission|ability|music|stopsound|playanimation|damage|ride|loot|schedule|scriptevent|tickingarea|fog|hud|testfor|testforblock|testforblocks|place|spreadplayers|recipe|alwaysday|mobevent|volumearea|transfer|locate|op|deop|kick|list)\s+(.*)$/s;
    const AMBIGUOUS = /^(say|tell|w|me|tag|give|clear|kill|fill|event|camera|music|damage|ride|loot|time|list|place|op|kick|schedule|function|enchant|weather|difficulty|recipe|transfer|locate|hud|fog|ability|clone|structure|effect)$/;
    // A command as well when the first argument is a sub-command keyword and more command arguments follow
    const SUBCOMMANDS = {
        event: /^entity$/, loot: /^(spawn|give|insert|replace)$/, time: /^(set|add|query)$/, music: /^(play|queue|stop|volume)$/,
        fog: /^(push|pop|remove)$/, schedule: /^(on_area_loaded|delay|clear)$/, place: /^(structure|feature|featurerule|jigsaw)$/,
        structure: /^(save|load|delete)$/, recipe: /^(give|take)$/, locate: /^(structure|biome)$/, ride: /^@/, damage: /^@/,
        camera: /^@/, hud: /^@/, ability: /^@/, transfer: /^@/,
    };
    const ARG_TOKEN = /(^|\s)(~|\^|-?\d|@[aeprsvn]\b|[a-z0-9_]+:[a-z0-9_]|"[^"]*"\s|true\b|false\b)/;

    function looksLikeCommand(s) {
        if (typeof s !== 'string') return false;
        const t = s.trim();
        if (STRONG_COMMANDS.test(t) || WEAK_COMMANDS.test(t)) return true;
        // function file paths: function ants_spawner1, /function quests/start
        if (/^\/?function\s+[\w./-]+$/.test(t) && /[_\/\d]|[a-z][A-Z]|^[a-z]+$/.test(t.split(/\s+/)[1])) return true;
        const m = ALL_COMMANDS.exec(t);
        if (!m) return false;
        // Sub-command keywords: event entity ..., camera @s set ..., loot spawn ..., time set ...
        const first = m[2].split(/\s+/)[0];
        const sub = SUBCOMMANDS[m[1].replace(/^\//, '')];
        if (sub && sub.test(first) && ARG_TOKEN.test(m[2].slice(first.length))) return true;
        // time set night, music play music.stinger.xxx: the sub-command is followed by a time name or an ID with dots / underscores
        if (sub && sub.test(first)) {
            const rest = m[2].slice(first.length).trim().split(/\s+/);
            if (rest[0] && rest.every(w => /^[a-z0-9_.:\-]+$/.test(w)) && (/[._:]/.test(rest[0]) || /^(day|night|noon|midnight|sunrise|sunset)$/.test(rest[0]))) return true;
        }
        // Command names that are also English words: require the first argument to look like a command argument (avoids "list of items: 3 swords")
        if (AMBIGUOUS.test(m[1])) return ARG_TOKEN.test(first + ' ');
        return ARG_TOKEN.test(m[2]);
    }

    /**
     * After an entity rename, sync the selectors inside commands: @e[name=old], @e[name="old name"], @e[name=!old],
     * and also the escaped name=\"old name\" inside JSON strings
     * @param {string} text
     * @param {Map<string,string>} renames old name -> new name
     * @returns {{ text: string, n: number }}
     */
    function renameSelectorNames(text, renames) {
        if (!renames || !renames.size || typeof text !== 'string') return { text, n: 0 };
        const hasSel = text.indexOf('name') >= 0 && text.indexOf('@') >= 0, hasSummon = /\bsummon\s/i.test(text);
        if (!hasSel && !hasSummon) return { text, n: 0 };
        let n = 0;
        const quote = (nv, q, esc) => (q || /[\s,\]=!"@\[]/.test(nv) || /[^\x21-\x7e]/.test(nv) ? (esc ? `\\"${nv}\\"` : `"${nv}"`) : nv);
        // Entity name produced by summon: summon <type> <name> [pos] or summon <type> [pos] [facing] [spawn event] <name>
        // Only the name argument is rewritten, otherwise @e[name=new] cannot find entities spawned later
        const summonFix = (src) => src.replace(/(?<!"(?:text|translate)"\s*:\s*\\?")(?<=^|[\s/"'`\[,(])(summon\s+[\w:.-]+)((?:[ \t]+(?:\\"(?:[^"\\\n]|\\[^"])*\\"|"[^"\n]*"|@[aeprsvc]\s*\[[^\]\n]*\]|[^\s"\\]+))*)/gi, (all, head, rest) => {
            const toks = [];
            rest.replace(/([ \t]+)(\\"(?:[^"\\\n]|\\[^"])*\\"|"[^"\n]*"|@[aeprsvc]\s*\[[^\]\n]*\]|[^\s"\\]+)/g, (m, sp, tk) => { toks.push([sp, tk]); return m; });
            const coord = (t) => /^(?:[~^]?-?\d*\.?\d*)+$/.test(t) && /[~^\d]/.test(t);
            const cand = toks.map((t, i) => i).filter(i => { const t = toks[i][1]; return !coord(t) && !/^facing$/i.test(t) && !t.startsWith('@'); });
            if (!cand.length) return all;
            let at = -1;
            if (cand[0] === 0) at = 0;                      // summon <type> <name> [pos]
            else if (cand.length >= 2) at = cand[cand.length - 1];   // ... <spawn event> <name>
            if (at < 0) return all;
            const tk = toks[at][1], esc = tk.startsWith('\\"'), q = esc || tk.startsWith('"');
            const raw = esc ? tk.slice(2, -2) : q ? tk.slice(1, -1) : tk;
            if (!renames.has(raw)) return all;
            n++;
            toks[at][1] = quote(renames.get(raw), q, esc);
            return head + toks.map(([sp, t]) => sp + t).join('');
        });
        text = hasSummon ? summonFix(text) : text;
        if (!hasSel) return { text, n };
        const out = text.replace(/(@[aeprsvc]\s*\[)([^\]]*)\]/g, (all, head, body) => {
            const nb = body.replace(/(\bname\s*=\s*!?\s*)(\\"(?:[^"\\]|\\[^"])*\\"|"(?:[^"\\]|\\.)*"|[^,\]]*)/g, (m, pre, val) => {
                const esc = val.startsWith('\\"');
                const q = esc || val.startsWith('"');
                const raw = esc ? val.slice(2, -2) : q ? val.slice(1, -1) : val.trim();
                if (!renames.has(raw)) return m;
                const nv = renames.get(raw);
                n++;
                return pre + quote(nv, q, esc);
            });
            return head + nb + ']';
        });
        return { text: out, n };
    }

    NS.renameSelectorNames = renameSelectorNames;
    /* * JSON files: decode each string, edit it, then re-encode (quoting the new name with JSON escapes so files stay valid) */
    NS.renameNamesInJsonText = (text, renames) => {
        let n = 0;
        const out = text.replace(/"(?:[^"\\\n]|\\.)*"/g, (lit) => {
            if (!/name|summon/i.test(lit)) return lit;
            let v; try { v = JSON.parse(lit); } catch (e) { return lit; }
            const r = renameSelectorNames(v, renames);
            if (!r.n) return lit;
            n += r.n;
            return JSON.stringify(r.text);
        });
        return { text: out, n };
    };
    NS.translateCommand = translateCommand;
    NS.looksLikeCommand = looksLikeCommand;
    NS.findCommandStart = findCommandStart;
})(typeof globalThis !== 'undefined' ? globalThis : this);
