/* Official names for block and item IDs. The ID list lives in
 * assets/lang/vanilla/ids.js; the names are fetched for the chosen language from
 * the official language file (Mojang/bedrock-samples resource_pack/texts/<locale>.lang)
 * through js/vanilla-lang.js, so no per-language table ships with the app.
 * Inside the toolbox the parent window may already hold everything; opened on its
 * own, this loads the two small scripts it needs from ../../js.
 * No online translation and no dictionary written by hand.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else (root.MCBE = root.MCBE || {}).BlockNames = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const LOCALES = [
        ['zh_CN', '简体中文'], ['zh_TW', '繁體中文'], ['en_US', 'English'], ['en_GB', 'English (UK)'],
        ['ja_JP', '日本語'], ['ko_KR', '한국어'], ['fr_FR', 'Français'], ['de_DE', 'Deutsch'],
        ['es_ES', 'Español'], ['es_MX', 'Español (Latinoamérica)'], ['pt_BR', 'Português (Brasil)'],
        ['pt_PT', 'Português (Portugal)'], ['ru_RU', 'Русский'], ['it_IT', 'Italiano'],
        ['pl_PL', 'Polski'], ['tr_TR', 'Türkçe'], ['nl_NL', 'Nederlands'], ['sv_SE', 'Svenska'],
        ['da_DK', 'Dansk'], ['nb_NO', 'Norsk bokmål'], ['fi_FI', 'Suomi'], ['cs_CZ', 'Čeština'],
        ['hu_HU', 'Magyar'], ['ro_RO', 'Română'], ['bg_BG', 'Български'], ['el_GR', 'Ελληνικά'],
        ['uk_UA', 'Українська'], ['id_ID', 'Bahasa Indonesia'], ['vi_VN', 'Tiếng Việt'],
        ['th_TH', 'ไทย'], ['ar_SA', 'العربية'], ['he_IL', 'עברית'], ['hi_IN', 'हिन्दी'],
    ];

    let ids = null;
    let index = null;
    let locale = 'zh_CN';
    const cache = Object.create(null);
    const pending = Object.create(null);

    function hostWindow() {
        try {
            const top = window.top;
            if (top && top !== window && top.MCBE_VANILLA_IDS) return top;
        } catch (e) { /* cross origin */ }
        try {
            const parent = window.parent;
            if (parent && parent !== window && parent.MCBE_VANILLA_IDS) return parent;
        } catch (e) { /* cross origin */ }
        return null;
    }

    function base() {
        return '../../lang/vanilla/';
    }

    function net() { return (typeof window !== 'undefined' && window.MCVanillaLang) || null; }

    function rootBase() {
        /* 这个文件在 tools/worldtext/src/ 下，assets 根目录要往上三层 (this file sits in tools/worldtext/src/; assets root is three levels up) */
        return '../../../';
    }

    function loadScript(src) {
        return new Promise(function (resolve) {
            const tag = document.createElement('script');
            tag.src = src;
            tag.async = false;
            tag.onload = function () { resolve(true); };
            tag.onerror = function () { resolve(false); };
            document.head.appendChild(tag);
        });
    }

    function idList() {
        if (ids) return ids;
        const host = hostWindow();
        const source = host ? host.MCBE_VANILLA_IDS : window.MCBE_VANILLA_IDS;
        ids = Array.isArray(source) || (source && typeof source.length === 'number') ? Array.prototype.slice.call(source) : [];
        index = new Map();
        ids.forEach(function (id, at) { index.set(key(id), at); });
        return ids;
    }

    function table(loc) {
        if (cache[loc]) return cache[loc];
        const live = net();
        if (live) {
            const arr = live.names(loc);
            if (arr && arr.length) cache[loc] = arr;
        }
        if (cache[loc]) return cache[loc];
        const host = hostWindow();
        const names = host ? host.MCBE_VANILLA_NAMES : window.MCBE_VANILLA_NAMES;
        const list = names && names[loc];
        if (list && list.length) cache[loc] = list;
        return cache[loc] || null;
    }

    /* minecraft:deepslate_diamond_ore -> deepslate_diamond_ore
       keeps legacy:<n> as is, drops a state suffix such as [pillar_axis=x] */
    function key(raw) {
        let text = String(raw == null ? '' : raw).trim();
        const bracket = text.indexOf('[');
        if (bracket >= 0) text = text.slice(0, bracket);
        if (!text || text.indexOf('legacy:') === 0) return text;
        const colon = text.indexOf(':');
        if (colon >= 0) text = text.slice(colon + 1);
        return text;
    }

    function locales() {
        return LOCALES.map(function (pair) { return { code: pair[0], native: pair[1] }; });
    }

    function setLocale(loc) {
        if (loc && LOCALES.some(function (pair) { return pair[0] === loc; })) locale = loc;
        return locale;
    }

    function getLocale() { return locale; }

    /* Loads the id list and the requested table. Inside the toolbox both are
       already in the parent window, so this resolves at once. */
    function load(loc) {
        const want = setLocale(loc || locale);
        if (table(want) && idList().length) return Promise.resolve(true);
        if (pending[want]) return pending[want];
        /* 译名改成运行时从官方语言文件取（js/vanilla-lang.js），本地不再存 <locale>_items.js
           (names now come from the official .lang at runtime; no per-language table ships) */
        if (!net()) {
            pending[want] = loadScript('../../js/vanilla-keys.js')
                .then(function () { return loadScript('../../js/vanilla-lang.js'); })
                .then(function () { return !!(net() && net().ready); })
                .then(function (ok) {
                    delete pending[want];
                    if (!ok) return false;
                    return load(want);
                });
            return pending[want];
        }
        pending[want] = net().ready(want).then(function (entry) {
            delete pending[want];
            if (ids) { ids = null; }
            idList();
            cache[want] = null;
            return !!(entry && entry.arr && entry.src !== 'none');
        }, function () { delete pending[want]; return false; });
        return pending[want];
    }

    function has(loc) { return !!table(loc || locale); }

    function nameFor(raw, loc) {
        const live = net();
        if (live) {
            const hit = live.nameOf(raw, loc || locale);
            if (hit) return hit;
        }
        const list = table(loc || locale);
        if (!list) return '';
        const at = idList().length ? index.get(key(raw)) : undefined;
        if (at == null) return '';
        return list[at] || '';
    }

    /* Preferred label for a block: official name, then the raw id. */
    function label(raw, loc) {
        const name = nameFor(raw, loc);
        const id = String(raw == null ? '' : raw);
        return name ? name : id;
    }

    function describe(raw, loc) {
        const text = String(raw == null ? '' : raw);
        const name = nameFor(text, loc);
        if (!name) return text;
        if (name === key(text)) return text;
        return name + '（' + text + '）';
    }

    return {
        locales: locales,
        load: load,
        has: has,
        setLocale: setLocale,
        getLocale: getLocale,
        nameFor: nameFor,
        label: label,
        describe: describe,
        key: key,
    };
});
