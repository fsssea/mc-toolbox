/* zlib inflate for Mojang LevelDB blocks and zip entries.
 * Android WebView often accepts only 'deflate' and not 'deflate-raw', so native is tried first here,
 * and construction or decoding failures fall back to pure-JS fflate (assets/js/ext/fflate.min.js). */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else (root.MCBE = root.MCBE || {}).inflate = api.inflate;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    function pure(bytes, kind) {
        const f = root.fflate;
        if (!f) throw new Error('inflate 不可用：缺少 fflate');
        return kind === 'deflate-raw' ? f.inflateSync(bytes) : f.unzlibSync(bytes);
    }

    async function native(bytes, kind) {
        const ds = new DecompressionStream(kind);
        const stream = new Blob([bytes]).stream().pipeThrough(ds);
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    async function inflate(bytes, kind) {
        if (typeof process !== 'undefined' && process.versions && process.versions.node) {
            const zlib = require('zlib');
            const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const out = kind === 'deflate-raw' ? zlib.inflateRawSync(buf) : zlib.inflateSync(buf);
            return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
        }
        if (typeof DecompressionStream === 'function') {
            try {
                return await native(bytes, kind);
            } catch (e) {
                /* 老 WebView：Unsupported compression format / 解码失败 → 走纯 JS (Old WebViews: Unsupported compression format / decoding failure -> pure JS) */
            }
        }
        return pure(bytes, kind);
    }

    return { inflate, inflatePure: pure };
});
