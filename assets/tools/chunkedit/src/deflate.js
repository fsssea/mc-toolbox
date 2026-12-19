/* zlib / gzip deflate for Java region chunks.
 * Same layering as inflate.js: node zlib first, then the native stream API,
 * then fflate in pure JS for old WebViews. */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else (root.MCBE = root.MCBE || {}).deflate = api.deflate;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    function pureJs(bytes, kind) {
        const f = root.fflate;
        if (!f) throw new Error('deflate 不可用：缺少 fflate');
        return kind === 'gzip' ? f.gzipSync(bytes, { level: 6 }) : f.zlibSync(bytes, { level: 6 });
    }

    async function native(bytes, kind) {
        const cs = new CompressionStream(kind === 'gzip' ? 'gzip' : 'deflate');
        const stream = new Blob([bytes]).stream().pipeThrough(cs);
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    async function deflate(bytes, kind) {
        const k = kind || 'deflate';
        if (typeof process !== 'undefined' && process.versions && process.versions.node) {
            const zlib = require('zlib');
            const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const out = k === 'gzip' ? zlib.gzipSync(buf, { level: 6 }) : zlib.deflateSync(buf, { level: 6 });
            return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
        }
        if (typeof CompressionStream === 'function') {
            try {
                return await native(bytes, k);
            } catch (e) {
                /* 老 WebView 不认 'deflate' → 交给 fflate (Old WebViews do not accept 'deflate' -> hand it to fflate) */
            }
        }
        return pureJs(bytes, k);
    }

    return { deflate, deflatePure: pureJs };
});