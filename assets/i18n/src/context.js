/* ================================================================
 * context.js -- context extraction: key allocation, deduplication, report recording
 * ================================================================ */
(function (root) {
    'use strict';
    const NS = root.AddonI18n;
    const { looksLikeText, isLikelyKey, sanitizeKey, isEmptyText } = NS;

    // Dynamic parts of JS template literals are replaced by these private-use characters during command processing
    //  n : restored verbatim as ${expr}
    //  n : restored as ${escaped(expr)} (moved from plain text into a JSON string)
    const SENTINEL_RE = /(\d+)|(\d+)/g;

    /**
     * Multi-line template literals often carry code indentation (every line after the first is indented by >=4 spaces);
     * strip that indentation and trailing whitespace before writing to lang so translators see clean text.
     */
    function dedentCode(text) {
        if (typeof text !== 'string' || text.indexOf('\n') < 0) return text;
        const lines = text.split('\n');
        const rest = lines.slice(1).filter(l => l.trim());
        if (!rest.length) return text;
        const ind = Math.min(...rest.map(l => /^[ \t]*/.exec(l)[0].length));
        if (ind < 4) return text;
        return lines.map((l, i) => (i ? l.slice(Math.min(ind, /^[ \t]*/.exec(l)[0].length)) : l).replace(/[ \t]+$/, '')).join('\n');
    }
    NS.dedentCode = dedentCode;

    // Compare the author and exported slot forms only for explicitly tagged allocations.
    const numberedValue = (s, style) => {
        if (style === 'sando') return s.replace(/%%|%([1-9][0-9]*)(?![0-9$])/g, (match, index) => index ? `%${index}$s` : match);
        if (style === 'bta-daily') return s.replace(/\{([01])\}/g, (_, index) => `%${Number(index) + 1}$s`);
        return s.replaceAll('{0}', '%1$s');
    };
    NS.numberedValue = numberedValue;
    const existingList = v => v instanceof Set ? [...v] : v != null ? [v] : [];

    // Used when claiming keys from the previous run to verify "is this translation the original sentence": placeholders, format codes, newlines and numbers must match and the lengths must be comparable
    function seriesFeat(s) {
        s = String(s).replace(/\\n/g, '\n');
        const plain = (NS.stripFormatting ? NS.stripFormatting(s) : s.replace(/§./g, '')).replace(/%\d+\$[sd]|%[sd]/g, '').replace(/\s+/g, '');
        return {
            ph: (s.match(/%\d+\$[sd]|%[sd]/g) || []).length,
            nl: (s.match(/\n/g) || []).length,
            codes: (s.replace(/(?:§r|\s)+$/i, '').match(/§[0-9a-v]/gi) || []).map(c => c.toLowerCase()).sort().join(''),
            nums: (s.replace(/%\d+\$[sd]/g, '').match(/\d+/g) || []).sort().join(','),
            len: plain.length,
            cjk: NS.hasCJK(s),
            plain,
        };
    }
    // A translation that is just the original plus a short marker (e.g. "tr:" prepended on restore) is not a translation into another language and must claim the original key.
    // The extra part must not contain digits, so "HP" does not claim "6 HP".
    function wrappedSame(a, b) {
        if (!a || !b || a === b) return false;
        const [s, l] = a.length <= b.length ? [a, b] : [b, a];
        const extraLen = l.length - s.length;
        if (extraLen <= 0 || extraLen > 4) return false;
        let extra = '';
        if (l.startsWith(s)) extra = l.slice(s.length);
        else if (l.endsWith(s)) extra = l.slice(0, extraLen);
        else return false;
        // Accept only markers ("tr:", punctuation); reject tails such as II or 6 that would turn it into another sentence.
        return !/[A-Za-z0-9]/.test(extra);
    }
    function seriesCompat(a, b, loose) {
        if (wrappedSame(a.plain, b.plain)) return true;
        if (a.ph !== b.ph || a.nl !== b.nl || a.codes !== b.codes || (!loose && a.nums !== b.nums)) return false;
        if (!a.len || !b.len) return a.len === b.len;
        const r = b.len / a.len;
        if (a.cjk === b.cjk) return r >= 0.4 && r <= 2.5;
        return a.cjk ? r >= 0.8 && r <= 10 : r >= 0.1 && r <= 1.2;
    }

    /**
     * When restoring translation-only langs, align this run's sequential originals with the previous run's keys (diff-like):
     * placeholders / newlines / format codes must match; closer digit counts and length ratios score higher; entries may be added or removed in between.
     * @returns Map(base key -> Map(index -> key))
     */
    function alignSeries(ctx) {
        const plan = new Map();
        if (!ctx.seriesLog || !ctx._seriesIdx) return plan;
        for (const [base, seq] of ctx.seriesLog) {
            const styles = new Set(seq.map(row => row.numbered).filter(Boolean));
            const exactKeys = new Set(seq.map(x => x.exact).filter(Boolean));
            const olds = (ctx._seriesIdx.get(base) || []).filter(([, k]) => !exactKeys.has(k) && !ctx.referenced.has(k)).map(([i, k]) => {
                const langs = [...(ctx.keyLangs.get(k) || [])];
                // Old keys on the side that has the original text: only those generated by the previous run of this tool (and whose original changed) can be claimed
                const v = existingList(ctx.existingValues.get(k));
                const f = v.map(seriesFeat);
                const numbered = styles.size ? new Map([...styles].map(style => [style, v.map(x => seriesFeat(numberedValue(x, style)))])) : null;
                return { i, k, v, f, numbered, en: ctx.prevKeys.has(k) || !langs.some(l => /^en_/.test(l)),
                    cjk: ctx.prevKeys.has(k) || !langs.some(l => /^(zh|ja|ko)_/.test(l)) };
            });
            // Old keys whose index jumps far away (hundreds of numbers in between) are usually long-dead entries and are not claimed
            for (let t = 1; t < olds.length; t++) if (olds[t].i - olds[t - 1].i > 200) { olds.length = t; break; }
            const news = seq.filter(x => !x.exact).map(x => ({ j: x.j, text: x.text, numbered: x.numbered, f: seriesFeat(x.numbered ? numberedValue(x.text, x.numbered) : x.text) }));
            if (!olds.length || !news.length) continue;
            const score = (a, bs) => {
                let best = -1;
                for (const b of bs) {
                    // When the original text survives intact inside the translation, its length ratio must not be compared with neighbouring sentences, otherwise a short marker drags the whole sequence off.
                    if (wrappedSame(a.plain, b.plain)) { if (best < 40) best = 40; continue; }
                    if (a.ph !== b.ph || a.nl !== b.nl || a.codes !== b.codes) continue;
                    let sc = 3 + (a.ph + a.nl + a.codes.length / 2) * 0.5 + (a.nums && a.nums === b.nums ? 1.5 : a.nums !== b.nums ? -0.6 : 0);
                    if (a.len && b.len) {
                        const r0 = a.cjk === b.cjk ? 1 : a.cjk ? 2.6 : 0.38;
                        sc += Math.max(-1, 1 - Math.abs(Math.log((b.len / a.len) / r0)) * 1.2);
                    }
                    if (sc > best) best = sc;
                }
                return best;
            };
            const N = news.length, M = olds.length;
            const band = Math.max(150, Math.abs(N - M) + 150);
            const W = 2 * band + 1;
            const center = (n) => Math.round(n * M / N);
            const at = (n, m) => { const d = m - center(n) + band; return d >= 0 && d < W ? n * W + d : -1; };
            const NEG = -1e9;
            // Banded DP (diff-like): the alignment with the highest pairing score; returns a list of [new index, old index]
            const runDP = (pairScore) => {
                const dp = new Float64Array((N + 1) * W).fill(NEG);
                const tb = new Uint8Array((N + 1) * W);   // 1 = paired, 2 = skip new original, 3 = skip old key
                dp[at(0, 0)] = 0;
                for (let m = 1; m <= Math.min(M, band); m++) { const x = at(0, m); if (x >= 0) { dp[x] = 0; tb[x] = 3; } }
                for (let n = 1; n <= N; n++) {
                    const c = center(n);
                    for (let m = Math.max(0, c - band); m <= Math.min(M, c + band); m++) {
                        const x = at(n, m);
                        let best = NEG, how = 0;
                        const up = at(n - 1, m);
                        if (up >= 0 && dp[up] > best) { best = dp[up]; how = 2; }
                        if (m > 0) {
                            const left = at(n, m - 1);
                            if (left >= 0 && dp[left] > best) { best = dp[left]; how = 3; }
                            const diag = at(n - 1, m - 1);
                            if (diag >= 0 && dp[diag] > NEG / 2) {
                                const sc = pairScore(n - 1, m - 1);
                                if (sc > 0 && dp[diag] + sc > best) { best = dp[diag] + sc; how = 1; }
                            }
                        }
                        dp[x] = best; tb[x] = how;
                    }
                }
                let n = N, m = -1, bestEnd = NEG;
                for (let mm = Math.max(0, center(N) - band); mm <= Math.min(M, center(N) + band); mm++) { const x = at(N, mm); if (x >= 0 && dp[x] > bestEnd) { bestEnd = dp[x]; m = mm; } }
                const out = [];
                while (n > 0 && m >= 0) {
                    const x = at(n, m);
                    if (x < 0) break;
                    const how = tb[x];
                    if (how === 1) { out.push([n - 1, m - 1]); n--; m--; }
                    else if (how === 2) n--;
                    else if (how === 3) m--;
                    else break;
                }
                return out;
            };
            const baseScore = (n, m) => {
                const o = olds[m], { f: a, numbered } = news[n];
                return (a.cjk ? o.cjk : o.en) ? score(a, numbered ? o.numbered.get(numbered) : o.f) : -1;
            };
            let pairs = runDP(baseScore);
            // Second pass: learn from the first pass which word usually maps to which translated word (Banner <-> flag, Statue <-> statue),
            // add that to the score and align again so long plain-text runs also line up.
            // Series with hundreds of entries would freeze the page for minutes if every band cell did word correlation; long series rely on the first pass's placeholders and lengths.
            if (pairs.length >= 40 && news.length <= 400 && olds.length <= 400) {
                const toks = (s, cjk) => {
                    const t = (NS.stripFormatting ? NS.stripFormatting(String(s)) : String(s)).replace(/\\n|%\d+\$s/g, ' ');
                    if (cjk) { const out = new Set(); const run = t.match(/[぀-ヿ㐀-鿿가-힯]+/g) || []; for (const r of run) { if (r.length === 1) out.add(r); for (let i = 0; i + 1 < r.length; i++) out.add(r.slice(i, i + 2)); } return out; }
                    return new Set((t.toLowerCase().match(/[a-zÀ-ɏ]{3,}/g) || []));
                };
                const nT = news.map(x => toks(x.text, x.f.cjk));
                const oT = olds.map(o => { const s = new Set(); for (const v of o.v) for (const t of toks(v, NS.hasCJK(v))) s.add(t); return s; });
                const cw = new Map(), ct = new Map(), cwt = new Map();
                const inc = (mp, k) => mp.set(k, (mp.get(k) || 0) + 1);
                for (const [n, m] of pairs) {
                    for (const w of nT[n]) inc(cw, w);
                    for (const t of oT[m]) inc(ct, t);
                    for (const w of nT[n]) for (const t of oT[m]) inc(cwt, w + '\u0000' + t);
                }
                const assoc = (w, t) => { const c = cwt.get(w + '\u0000' + t) || 0; return c < 2 ? 0 : c / Math.sqrt(cw.get(w) * ct.get(t)); };
                const lex = (n, m) => {
                    let sum = 0, cnt = 0;
                    for (const w of nT[n]) {
                        if ((cw.get(w) || 0) < 2) continue;
                        cnt++;
                        let best = 0;
                        for (const t of oT[m]) { const v = assoc(w, t); if (v > best) best = v; }
                        sum += best;
                    }
                    return cnt ? sum / cnt : null;
                };
                pairs = runDP((n, m) => {
                    const sc = baseScore(n, m);
                    if (sc <= 0) return sc;
                    const l = lex(n, m);
                    return l == null ? sc : sc + (l - 0.25) * 6;
                });
            }
            const map = new Map();
            for (const [n, m] of pairs) map.set(news[n].j, olds[m].k);
            if (map.size) plan.set(base, map);
        }
        return plan;
    }
    NS.alignSeries = alignSeries;

    class ExtractContext {
        constructor(options = {}) {
            this.knownKeys = options.knownKeys || new Set();         // All lang keys already present in the add-on
            this.existingValues = options.existingValues || new Map(); // Key -> value already present in the source-language lang
            this.keyLangs = options.keyLangs || new Map();           // Key -> Set(languages that have this key)
            this.prevKeys = options.prevKeys || new Set();           // Keys written into lang by the previous conversion (after the marker line)
            this.claimed = new Set();      // Existing keys already claimed in this conversion (generated by the previous one)
            this.nameAliases = new Map();    // Keys for another spelling of the same name (item.x / item.x.name / different case) -> the key to reuse
            this.sourceOverride = new Map();
            this.alignPlan = options.alignPlan || null;   // Base key -> (index -> previous key)
            this.seriesLog = options.recordSeries ? new Map() : null;
            this.tagStrip = new Map();
            this.keyCopies = new Map();      // New key -> old key: languages without the new key copy the old key's value       // key -> UI prefix to strip from the start of the old translation ("dingUI:quota_blue§z") // key -> { value: new source, olds: [old sources] }: reuse the default name key and update the source
            this.reusedPrev = 0;
            this.splitNewlines = options.splitNewlines !== false;
            this.entries = new Map();      // New key -> { value, file, kind }
            this.keyFiles = new Map();     // Key -> Set(files that use it)
            this.used = new Set(this.knownKeys);
            this.dedupe = new Map();
            this.referenced = new Map();   // Referenced existing key -> file
            this.untranslatable = [];      // { file, where, text, reason }
            this.warnings = [];
            this.inputTables = [];         // Player-input matching (chat keywords / regex), export only
            this.soldierFormKeys = new Set();  // Author dictionary keys used by the native soldier form.
            this.numberedScriptKeys = new Map();  // Already allocated keys → author placeholder style.
            this.translations = new Map(); // Key -> Map(language -> existing translation), from the script's built-in language table
            this.packEntries = new Map();  // Pack root -> Map(key -> value), used for pack.name / pack.description
            this.stats = { files: 0 };
        }

        /**
         * Allocate a key for a piece of text.
         * baseKey : the desired key name
         * scope   : deduplication scope; identical text in the same scope reuses one key. null = no deduplication
         */
        alloc(baseKey, text, opts = {}) {
            const key = this._alloc(baseKey, text, opts);
            // Record which files use each key (when several packs are bundled, lang is written per pack based on the file's pack)
            if (opts.file) {
                if (!this.keyFiles.has(key)) this.keyFiles.set(key, new Set());
                this.keyFiles.get(key).add(opts.file);
            }
            return key;
        }

        /**
         * UI-routed marker in titles (ACHV§l Progress): the marker stays outside the translation, only the visible text after it goes into lang.
         * All allocation still goes through alloc/_alloc (series index, rehearsal alignment, deduplication identical to the legacy path); only entries / tagStrip are adjusted after _alloc.
         * - Idle keys starting with the tag in the same series: migration is possible only when there is exactly one (the old value must be verifiable); zero means allocate the body text, several means fall back conservatively
         * - The whole text is already claimed elsewhere (shared), alloc returned no single candidate, or the old value cannot be migrated safely: keep the legacy behaviour (whole segment) and warn
         * Returns { key, split }. With split=false the caller takes the legacy path (the whole-segment key is allocated and a further alloc hits the dedup cache).
         */
        allocMarked(baseKey, tag, body, meta, contested = null) {
            const full = tag + body;
            if (!this._achvKeys) this._achvKeys = new Map();
            if (this._achvKeys.has(full)) return { key: this._achvKeys.get(full), split: true };
            const base = sanitizeKey(baseKey);
            const free = (k) => !this.entries.has(k) && !this.claimed.has(k) && !this.referenced.has(k);
            const valsOf = (k) => { const ev = this.existingValues.get(k); return (ev instanceof Set ? [...ev] : ev != null ? [ev] : []).filter(v => typeof v === 'string'); };
            const cands = [...this.knownKeys].filter(k => (k === base || (k.startsWith(base + '_') && /^[1-9]\d*$/.test(k.slice(base.length + 1)))) &&
                free(k) && valsOf(k).some(v => v.startsWith(tag)));
            const shared = this.dedupe.has(meta.scope + '\u0000' + full);
            const keep = (key, why) => { this.warn(`${meta.file}: ACHV 标题 "${full}" ${why}，保持整段（路由标记仍在译文里，请人工确认译文没有改动 ACHV）`); return { key, split: false }; };
            const splitAs = (key) => {
                this.entries.set(key, { value: body, file: meta.file, kind: meta.kind });
                this.dedupe.delete(meta.scope + '\u0000' + full);
                this._achvKeys.set(full, key);
                return { key, split: true };
            };
            if (!cands.length) {
                if (shared) return keep(this.alloc(baseKey, full, meta), '的整段文字已被别处使用');
                if (contested) {
                    // The visible text is also plain title text of the same series: after splitting both keys hold body text, so the old key cannot be claimed by text alone.
                    // Only when the number of idle same-series old keys in the old lang exactly equals the number of distinct static title texts in this file (previous output: one key per title)
                    // are they claimed in order of appearance (matching the first conversion's allocation order); otherwise the whole segment is allocated with the legacy parameters and split only when a brand-new key comes back
                    const idx = (k) => k === base ? 0 : +k.slice(base.length + 1);
                    const oldKeys = [...this.knownKeys].filter(k => (k === base || (k.startsWith(base + '_') && /^[1-9]\d*$/.test(k.slice(base.length + 1)))) && !this.referenced.has(k)).sort((a, b) => idx(a) - idx(b));
                    // Match one to one in order of appearance: the i-th title text (the text after the marker for ACHV) must look like the original/translation of the i-th old key
                    // (placeholders, format codes, digits and length ratio, using the same series-claim rules); if any pair mismatches, nothing is claimed
                    const aligned = contested.consumers.length > 0 && oldKeys.length === contested.consumers.length &&
                        oldKeys.every((k, i) => valsOf(k).some(v => seriesCompat(seriesFeat(contested.consumers[i]), seriesFeat(v), true)));
                    if (!aligned) {
                        const key = this.alloc(baseKey, full, meta);   // Same parameters as the legacy path
                        if (this.knownKeys.has(key)) return keep(key, `的可见文字 "${body}" 也用于普通标题，旧键 ${key} 的归属无法确认`);
                        return splitAs(key);
                    }
                }
                const key = this.alloc(baseKey, body, { ...meta, scope: 'script\u0000ui-marker:ACHV' });
                this._achvKeys.set(full, key);
                return { key, split: true };
            }
            const key = this.alloc(baseKey, full, meta);     // Same parameters as the legacy path: index, seriesLog, alignPlan and dedup all identical
            if (cands.length > 1) return keep(key, `有多个同系列旧键（${cands.join('、')}）含 ACHV，无法确认身份`);
            if (shared) return keep(key, '的整段文字已被别处使用');
            if (key !== cands[0]) return keep(key, `的旧键 ${cands[0]} 没有被认领`);
            const vals = valsOf(key);
            const ok = vals.every(v => v.startsWith(tag) ? !v.slice(tag.length).includes('ACHV') : !v.includes('ACHV'));
            if (!ok) return keep(key, `的旧译文（键 ${key}）含 ACHV 但不是以 "${tag}" 开头，不能安全迁移`);
            this.tagStrip.set(key, tag);
            return splitAs(key);
        }

        _alloc(baseKey, text, { file = '', kind = '', scope = null, numbered = false } = {}) {
            text = dedentCode(text);
            const base = sanitizeKey(baseKey);
            if (scope) {
                const d = this.dedupe.get(scope + '\u0000' + text);
                if (d) return d;
            }
            let key;
            // The script text is exactly an existing item / block / entity name (music disc, item name): reuse that name key instead of creating another
            const npcName = kind === 'dialogue' && /\.npc_name$/.test(base);
            if ((/^(script|item|block|entity|ui)$/.test(kind) || npcName) && !this.entries.has(base)) {
                if (!this._nameIdx) {
                    this._nameIdx = new Map();
                    for (const [k, ev] of this.existingValues) {
                        if (!/^(item|tile|entity)\.[^.]+(\.name)?(\.short)?$/.test(k)) continue;
                        for (const v of (ev instanceof Set ? ev : [ev])) {
                            if (typeof v !== 'string') continue;
                            // Also register the form with leading and trailing colour codes stripped (display code pulls a leading §b out)
                            for (const x of new Set([v, v.replace(/^(?:\u00a7.)+|(?:\u00a7.)+$/g, '')])) { if (!x) continue; if (!this._nameIdx.has(x)) this._nameIdx.set(x, []); this._nameIdx.get(x).push(k); }
                        }
                    }
                }
                const ks = this._nameIdx.get(text) || [];
                // Scripts: any existing name qualifies; NPC names: entity names; items / blocks / entities: only the one with the same ID (case-insensitive, with or without .name)
                const idOf = (k) => k.replace(/^(item|tile|entity)\./, '').replace(/\.name$/, '').toLowerCase();
                const nk = kind === 'script' || kind === 'ui' ? ks[0] : npcName ? ks.find(k => k.startsWith('entity.')) : ks.find(k => idOf(k) === idOf(base));
                if (nk) { if (scope) this.dedupe.set(scope + '\u0000' + text, nk); return nk; }
            }
            // The item / block / entity's own default name key (item.x.name, tile.x.name) is already in lang but display_name holds different text:
            // display_name overrides that lang entry and the entry is now useless -> reuse this key and update the source to the display_name text (no _1 key)
            // The same name key in lang (different case, without .name, also counts)
            let own = null;
            if (/^(item|block|entity)$/.test(kind) && /^(item|tile|entity)\.[^.]+\.name$/.test(base) && base.indexOf(':') > 0) {
                if (this.knownKeys.has(base)) own = base;
                else {
                    const want = new Set([base.toLowerCase(), base.replace(/\.name$/, '').toLowerCase()]);
                    if (!this._lowerKeys) { this._lowerKeys = new Map(); for (const k of this.knownKeys) { const l = k.toLowerCase(); if (!this._lowerKeys.has(l)) this._lowerKeys.set(l, []); this._lowerKeys.get(l).push(k); } }
                    for (const w of want) if (this._lowerKeys.has(w)) { own = this._lowerKeys.get(w)[0]; break; }
                }
                if (own) {
                    // Other spellings of the same name (item.x and item.x.name both present, different case): merge into the reused key when writing lang instead of emitting both
                    if (!this._lowerKeys) { this._lowerKeys = new Map(); for (const k of this.knownKeys) { const l = k.toLowerCase(); if (!this._lowerKeys.has(l)) this._lowerKeys.set(l, []); this._lowerKeys.get(l).push(k); } }
                    for (const w of [base.toLowerCase(), base.replace(/\.name$/, '').toLowerCase()]) for (const k of this._lowerKeys.get(w) || []) if (k !== own && !this.nameAliases.has(k)) this.nameAliases.set(k, own);
                }
            }
            if (own && !this.entries.has(own) && !this.claimed.has(own) && !this.referenced.has(own)) {
                const base0 = base;
                const olds = [];
                for (const k of [own, ...[...this.nameAliases].filter(([, o]) => o === own).map(([a]) => a)]) {
                    const ev = this.existingValues.get(k);
                    for (const v of ev instanceof Set ? ev : ev != null ? [ev] : []) if (!olds.includes(v)) olds.push(v);
                }
                // Only treat the old value as a stale source when it is in the same language as the new text (both English / both Chinese); other languages are translations and go to the logic below
                if (olds.includes(text) && own !== base0) { this.claimed.add(own); if (scope) this.dedupe.set(scope + '\u0000' + text, own); return own; }
                if (!olds.includes(text) && olds.some(o => NS.hasCJK(o) === NS.hasCJK(text))) {
                    // Only old sources in the same language as the new text count (the other language is a translation and must be kept)
                    this.sourceOverride.set(own, { value: text, olds: olds.filter(o => NS.hasCJK(o) === NS.hasCJK(text)) });
                    this.entries.set(own, { value: text, file, kind });
                    this.claimed.add(own);
                    if (scope) this.dedupe.set(scope + '\u0000' + text, own);
                    return own;
                }
            }
            // Same-series keys generated by the previous conversion (base, base_1, base_2, ... with possible gaps from deleted entries):
            // 1) Identical source (the previous en_US.lang was restored too) -> reuse directly
            // 2) Translation-only, with no source-side language (only the translated zh_CN.lang was restored) -> claim in order.
            // A new version may extract a few entries more or fewer, shifting every index: verify placeholders, format codes, newlines, digits and length before claiming,
            // skip mismatches, and use feature-bearing entries (placeholders, format codes, digits, ...) to correct the shift
            if (!this._seriesIdx) {
                this._seriesIdx = new Map();
                this._seriesPos = new Map();
                this._valIdx = new Map();
                this._featCache = new Map();
                const put = (b, i, k) => { if (!this._seriesIdx.has(b)) this._seriesIdx.set(b, []); this._seriesIdx.get(b).push([i, k]); };
                for (const k of this.knownKeys) {
                    put(k, 0, k);
                    const m = /^(.+)_([1-9]\d*)$/.exec(k);
                    if (m) put(m[1], +m[2], k);
                }
                for (const [b, v] of this._seriesIdx) {
                    v.sort((a, c) => a[0] - c[0]);
                    const pos = new Map();
                    for (const [i, k] of v) if (!pos.has(k) || i < pos.get(k)) pos.set(k, i);
                    this._seriesPos.set(b, pos);
                }
                for (const [k, ev] of this.existingValues) {
                    const vs = ev instanceof Set ? ev : ev != null ? [ev] : [];
                    for (const v of vs) {
                        if (typeof v !== 'string') continue;
                        let a = this._valIdx.get(v);
                        if (!a) this._valIdx.set(v, a = []);
                        a.push(k);
                    }
                }
            }
            const seriesI = this._seriesIdx.get(base) || [];
            if (seriesI.length > 1 || (seriesI.length === 1 && this.keyLangs.size)) {
                const reserved = this.btaTransferKeys;
                const owner = base === 'script.i18n.str' && reserved &&
                    [...reserved].find(([, binding]) => binding.file === file && binding.source === text);
                const free = (k) => !reserved?.has(k) && !this.claimed.has(k) && !this.entries.has(k) && !this.referenced.has(k);
                const pos = this._seriesPos.get(base);
                let hit = owner ? owner[0] : null, hitI = owner ? -1 : Infinity;
                const exact = this._valIdx.get(text) || [];
                const equivalent = numbered ? this._valIdx.get(numberedValue(text, numbered)) || [] : [];
                for (const k of exact.concat(equivalent)) {
                    if (!free(k)) continue;
                    const i = pos.get(k);
                    if (i != null && i < hitI) { hitI = i; hit = k; }
                }
                if (!this._seriesState) this._seriesState = new Map();
                if (!this._seriesState.has(base)) this._seriesState.set(base, { ord: 0, off: 0 });
                const st = this._seriesState.get(base), j = st.ord++;
                if (this.seriesLog) { if (!this.seriesLog.has(base)) this.seriesLog.set(base, []); this.seriesLog.get(base).push({ j, text, numbered, exact: hit || null }); }
                const planned = this.alignPlan && this.alignPlan.get(base);
                if (!hit && planned) {
                    // The claim plan from the rehearsal alignment (see alignSeries)
                    const k = planned.get(j);
                    if (k && free(k)) {
                        this.claimed.add(k);
                        this.reusedPrev++;
                        this.entries.set(k, { value: text, file, kind });
                        if (scope) this.dedupe.set(scope + '\u0000' + text, k);
                        return k;
                    }
                } else if (!hit && this.keyLangs.size) {
                    const cjk = NS.hasCJK(text);
                    const sideOf = (l) => cjk ? /^(zh|ja|ko)_/.test(l) : /^en_/.test(l);
                    const a = seriesFeat(numbered ? numberedValue(text, numbered) : text);
                    const strong = a.ph + a.nl + a.codes.length / 2 + (a.nums ? 1 : 0) > 0;
                    const e = j + st.off;
                    // Sentences without placeholders, newlines, format codes or digits can only claim the same index. With those features, search the nearest match within 80 entries either way.
                    // Previously every new sentence recomputed the whole series' translations, stalling on every file for a 4000-entry series.
                    const feats = (k) => {
                        let f = this._featCache.get(k);
                        if (f) return f;
                        const ev = this.existingValues.get(k);
                        const vs = ev instanceof Set ? [...ev] : ev != null ? [ev] : [];
                        f = vs.map(seriesFeat);
                        this._featCache.set(k, f);
                        return f;
                    };
                    const eligible = (k) => free(k) && (this.prevKeys.has(k) || ![...(this.keyLangs.get(k) || [])].some(sideOf));
                    const lower = (target) => {
                        let lo = 0, hi = seriesI.length;
                        while (lo < hi) {
                            const mid = (lo + hi) >> 1;
                            if (seriesI[mid][0] < target) lo = mid + 1; else hi = mid;
                        }
                        return lo;
                    };
                    let best = null;
                    const from = lower(strong ? e - 80 : e), to = strong ? e + 80 : e;
                    for (let p = from; p < seriesI.length && seriesI[p][0] <= to; p++) {
                        const [i, k] = seriesI[p];
                        if (!eligible(k)) continue;
                        const profiles = numbered ? existingList(this.existingValues.get(k)).map(v => seriesFeat(numberedValue(v, numbered))) : feats(k);
                        if (!profiles.some(f => seriesCompat(a, f, i === e))) continue;
                        if (!best || Math.abs(i - e) < Math.abs(best[0] - e)) best = [i, k];
                    }
                    if (best && (strong ? Math.abs(best[0] - e) <= 80 : best[0] === e)) {
                        hit = best[1];
                        if (strong) st.off = best[0] - j;
                        this.claimed.add(hit);
                        this.reusedPrev++;
                        this.entries.set(hit, { value: text, file, kind });
                        if (scope) this.dedupe.set(scope + '\u0000' + text, hit);
                        return hit;
                    }
                    hit = null;
                }
                if (hit) {
                    this.claimed.add(hit);
                    if (owner) this.entries.set(hit, { value: text, file, kind });
                    if (scope) this.dedupe.set(scope + '\u0000' + text, hit);
                    return hit;
                }
            }
            // The add-on already has this key with the same value -> reuse directly
            const ev = this.existingValues.get(base);
            const evList = ev instanceof Set ? [...ev] : (ev != null ? [ev] : []);
            if (evList.includes(text) || numbered && evList.includes(numberedValue(text, numbered))) {
                key = base;
            } else if (evList.length && evList.every(v => NS.hasCJK(v) !== NS.hasCJK(text)) && !this.entries.has(base) && !this.referenced.has(base)
                && evList.some(v => seriesCompat(seriesFeat(numbered ? numberedValue(text, numbered) : text), seriesFeat(numbered ? numberedValue(v, numbered) : v), true))) {
                // The existing key's value is in another language (en_US "Altar" for "祭坛") -> treat it as the translation of the same entry, reuse the key,
                // and the source is only added to language files missing that key
                key = base;
                this.entries.set(key, { value: text, file, kind });
            } else {
                key = base;
                let i = 1;
                while (this.used.has(key)) key = `${base}_${i++}`;
                this.used.add(key);
                this.entries.set(key, { value: text, file, kind });
            }
            if (scope) this.dedupe.set(scope + '\u0000' + text, key);
            return key;
        }

        addTranslation(key, lang, value) {
            if (!this.translations.has(key)) this.translations.set(key, new Map());
            const m = this.translations.get(key);
            if (!m.has(lang)) m.set(lang, value);
        }

        ref(key, file) {
            if (typeof key === 'string') key = key.replace(/^%(?=[^%\s])/, '');   // "%tile.x.name" references tile.x.name
            if (typeof key === 'string' && !this.referenced.has(key)) this.referenced.set(key, file);
        }

        report(file, where, text, reason) {
            if (isEmptyText(text)) return;
            // Entries that are only format codes (§u), digits, technical IDs or existing translation keys are not player-facing and stay out of the report
            if (!NS.looksLikeText(text) || this.isKey(text)) return;
            this.untranslatable.push({ file, where, text, reason });
        }

        warn(msg) {
            this.warnings.push(msg);
        }

        setPackEntry(packRoot, key, value) {
            if (!this.packEntries.has(packRoot)) this.packEntries.set(packRoot, new Map());
            this.packEntries.get(packRoot).set(key, value);
        }

        isKey(s) {
            // In Bedrock, "%keyname" means "translate by this key" (e.g. "%tile.mod.block.name") and counts as an existing key as well
            if (typeof s === 'string' && /^\s*%[A-Za-z]/.test(s) && isLikelyKey(s.trim().slice(1), this.knownKeys)) return true;
            return isLikelyKey(s, this.knownKeys);
        }

        /**
         * Turn a piece of text into a rawtext node array.
         * - Leading and trailing format codes / whitespace are kept as separate {text} nodes
         * - Split newlines into separate keys on demand (lang values cannot contain real newlines)
         * - Emit translate + with when the text carries dynamic placeholders
         * Return null when no translation is needed.
         */
        rawParts(text, baseKey, meta = {}) {
            if (typeof text !== 'string') return null;
            const hasSentinel = /\d+|\d+/.test(text);
            const literalOnly = text.replace(SENTINEL_RE, ' ');
            // mode 'display': the position is known to be player-facing (signs, NPC dialogue), so any text gets translated
            // Key references such as "%stats.total" are not text: a segment containing only references, format codes and punctuation is not extracted
            const textOk = (t) => meta.mode === 'display' ? (NS.hasLetters(NS.stripKeyRefs(t)) || NS.isPunctText(t)) : (looksLikeText(t, meta.mode || 'loose') || (meta.punct && NS.isShownText(t)));
            if (!textOk(literalOnly)) return null;
            // A segment mixing key references with other text: once written to lang the % is escaped to %% and the reference breaks -> leave it and list it as needing human translation
            if (NS.hasKeyRefs(literalOnly)) {
                if (meta.file) this.report(meta.file, meta.where || '文本', text.replace(SENTINEL_RE, '…'), '含 %键 引用（游戏按键翻译），写进 lang 会失效，保持原样');
                return null;
            }
            if (!hasSentinel && this.isKey(text)) { this.ref(text.trim(), meta.file); return null; }

            const nodes = [];
            // Segments written to lang in full before (including the UI marker): reuse that key, strip the leading marker from every language value and keep the translation
            const allocT = (value) => {
                if (tagged) {
                    const full = tagged + value;
                    for (const [k, ev] of this.existingValues) {
                        if (!(ev instanceof Set ? ev.has(full) : ev === full)) continue;
                        if (this.entries.has(k) || this.claimed.has(k) || this.referenced.has(k)) continue;
                        this.claimed.add(k);
                        this.entries.set(k, { value, file: meta.file, kind: meta.kind });
                        if (meta.scope) this.dedupe.set(meta.scope + '\u0000' + value, k);
                        this.tagStrip.set(k, tagged);
                        return k;
                    }
                }
                return this.alloc(baseKey, value, meta);
            };
            const m = /^((?:§.|\s)*)([\s\S]*?)((?:§.|\s)*)$/.exec(text);
            let lead = m[1], body = m[2];
            const tail = m[3];
            // A leading internal marker for custom UIs ("dingUI:quota_blue§z remaining days..."): keep it verbatim outside the translation and translate only the text after it
            const tag = /^([A-Za-z_][\w-]*(?::[\w.\/-]+|_[\w.\/-]*)(?:§.)+)(?=[\s\S])/.exec(body);
            let tagged = null;
            if (tag && textOk(body.slice(tag[1].length).replace(SENTINEL_RE, ' '))) { lead += tag[1]; body = body.slice(tag[1].length); tagged = tag[1]; }
            if (lead) nodes.push({ text: lead });

            if (hasSentinel) {
                const args = [];
                let n = 0;
                const value = NS.pctArgs(body).replace(SENTINEL_RE, (s) => {
                    args.push({ text: s });
                    return `%${++n}$s`;
                });
                const key = allocT(value);
                nodes.push({ translate: key, with: { rawtext: args } });
            } else {
                const lines = this.splitNewlines && !meta.noSplit ? body.split(/\r?\n/) : [body];
                lines.forEach((line, i) => {
                    if (i > 0) nodes.push({ text: '\n' });
                    if (!line) return;
                    if (textOk(line)) {
                        nodes.push({ translate: lines.length === 1 ? allocT(line) : this.alloc(baseKey, line, meta) });
                    } else {
                        nodes.push({ text: line });
                    }
                });
            }
            if (tail) nodes.push({ text: tail });
            return nodes;
        }

        /**
         * Recursively process one RawMessage object ({rawtext:[...]}), turning text nodes into translate.
         * Mutates in place; returns whether anything changed.
         */
        processRawMessage(msg, baseKey, meta = {}) {
            if (!msg || typeof msg !== 'object') return false;
            // First register the keys already used in this message ({"translate":"world.command.x"} in a tellraw converted by the legacy path),
            // so that allocating keys for other text in the same message does not treat them as "generated last time, claimable"
            if (!meta._scanned) {
                const walkRefs = (o) => { if (!o || typeof o !== 'object') return; if (typeof o.translate === 'string') this.ref(o.translate, meta.file); for (const v of Array.isArray(o) ? o : Object.values(o)) walkRefs(v); };
                walkRefs(msg);
                meta = { ...meta, _scanned: true };
            }
            let changed = false;
            if (typeof msg.translate === 'string') this.ref(msg.translate, meta.file);
            if (msg.with && typeof msg.with === 'object' && !Array.isArray(msg.with)) {
                if (this.processRawMessage(msg.with, baseKey, meta)) changed = true;
            }
            if (Array.isArray(msg.rawtext)) {
                const out = [];
                for (const node of msg.rawtext) {
                    if (node && typeof node === 'object' && typeof node.text === 'string'
                        && Object.keys(node).length === 1) {
                        const parts = this.rawParts(node.text, baseKey, meta);
                        if (parts) { out.push(...parts); changed = true; continue; }
                    } else if (node && typeof node === 'object') {
                        if (this.processRawMessage(node, baseKey, meta)) changed = true;
                    }
                    out.push(node);
                }
                if (changed) msg.rawtext = out;
            }
            return changed;
        }
    }

    NS.ExtractContext = ExtractContext;
    NS.SENTINEL_RE = SENTINEL_RE;
})(typeof globalThis !== 'undefined' ? globalThis : this);
