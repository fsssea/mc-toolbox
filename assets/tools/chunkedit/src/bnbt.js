/* Big-endian NBT (Java Edition), read and write.
 *
 * The tag shape is deliberately the same as worldtext/src/nbt.js
 * ({t, n, v}; list => {et, items}), so a Bedrock tag and a Java tag can be
 * converted by walking the tree instead of re-parsing bytes.
 *
 * 64-bit values are BigInt end to end: a chunk's packed block-state array is
 * signed and would lose bits if it went through Number.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else (root.MCBE = root.MCBE || {}).BNBT = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const T = {
        END: 0, BYTE: 1, SHORT: 2, INT: 3, LONG: 4, FLOAT: 5, DOUBLE: 6,
        BYTE_ARRAY: 7, STRING: 8, LIST: 9, COMPOUND: 10, INT_ARRAY: 11, LONG_ARRAY: 12,
    };
    const text = new TextDecoder('utf-8');
    const utf8 = new TextEncoder();

    class Reader {
        constructor(bytes, offset) {
            this.bytes = bytes;
            this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            this.p = offset || 0;
        }
        get left() { return this.bytes.length - this.p; }
        u8() { return this.bytes[this.p++]; }
        i8() { return this.view.getInt8(this.p++); }
        i16() { const v = this.view.getInt16(this.p, false); this.p += 2; return v; }
        i32() { const v = this.view.getInt32(this.p, false); this.p += 4; return v; }
        i64() { const v = this.view.getBigInt64(this.p, false); this.p += 8; return v; }
        f32() { const v = this.view.getFloat32(this.p, false); this.p += 4; return v; }
        f64() { const v = this.view.getFloat64(this.p, false); this.p += 8; return v; }
        slice(n) {
            if (n < 0 || this.p + n > this.bytes.length) throw new Error('NBT 被截断');
            const v = this.bytes.subarray(this.p, this.p + n);
            this.p += n;
            return v;
        }
        str() {
            const n = this.i16();
            if (n < 0) throw new Error('NBT 字符串长度非法');
            return text.decode(this.slice(n));
        }
    }

    function readPayload(r, type) {
        switch (type) {
            case T.BYTE: return r.i8();
            case T.SHORT: return r.i16();
            case T.INT: return r.i32();
            case T.LONG: return r.i64();
            case T.FLOAT: return r.f32();
            case T.DOUBLE: return r.f64();
            case T.BYTE_ARRAY: return r.slice(r.i32());
            case T.STRING: return r.str();
            case T.LIST: {
                const et = r.u8();
                const n = r.i32();
                if (n < 0 || n > 1 << 24) throw new Error('NBT 列表长度非法');
                const items = [];
                /* 每个元素也包成 {t,n,v}，和 compound 里的字段、和基岩 palette 的 (Every element is also wrapped as {t,n,v}, matching the fields inside a compound and the Bedrock palette's)
                   形状保持一致，转换代码就不必两套读法（keeping the shape identical means the conversion needs only one reader） */
                for (let i = 0; i < n; i++) items.push({ t: et, n: '', v: readPayload(r, et) });
                return { et, items };
            }
            case T.COMPOUND: {
                const fields = [];
                for (;;) {
                    const ct = r.u8();
                    if (ct === T.END) break;
                    fields.push({ t: ct, n: r.str(), v: readPayload(r, ct) });
                }
                return fields;
            }
            case T.INT_ARRAY: {
                const n = r.i32();
                const a = [];
                for (let i = 0; i < n; i++) a.push(r.i32());
                return a;
            }
            case T.LONG_ARRAY: {
                const n = r.i32();
                const a = [];
                for (let i = 0; i < n; i++) a.push(r.i64());
                return a;
            }
            default: throw new Error('未知 NBT 类型 ' + type);
        }
    }

    /** One root tag (Java chunks are a single unnamed compound). */
    function readRoot(bytes, offset) {
        const r = new Reader(bytes, offset || 0);
        const t = r.u8();
        if (t === T.END) return null;
        const name = r.str();
        return { t: t, n: name, v: readPayload(r, t) };
    }

    function read(bytes) {
        const tag = readRoot(bytes, 0);
        if (!tag) throw new Error('这是空的 NBT');
        return tag;
    }

    const utf8Cache = new Map();
    function strBytes(value) {
        const s = String(value);
        let body = utf8Cache.get(s);
        if (!body) {
            body = utf8.encode(s);
            if (utf8Cache.size < 4096) utf8Cache.set(s, body);
        }
        if (body.length > 65535) throw new Error('字符串超过 NBT 上限');
        const head = new Uint8Array(2);
        new DataView(head.buffer).setInt16(0, body.length, false);
        const out = new Uint8Array(2 + body.length);
        out.set(head, 0);
        out.set(body, 2);
        return out;
    }

    function numBytes(size, write) {
        const b = new Uint8Array(size);
        write(new DataView(b.buffer));
        return b;
    }

    function join(parts) {
        let n = 0;
        for (let i = 0; i < parts.length; i++) n += parts[i].length;
        const out = new Uint8Array(n);
        let o = 0;
        for (let i = 0; i < parts.length; i++) { out.set(parts[i], o); o += parts[i].length; }
        return out;
    }

    function writePayload(type, value) {
        switch (type) {
            case T.BYTE: return numBytes(1, function (v) { v.setInt8(0, value | 0); });
            case T.SHORT: return numBytes(2, function (v) { v.setInt16(0, value | 0, false); });
            case T.INT: return numBytes(4, function (v) { v.setInt32(0, value | 0, false); });
            case T.LONG: return numBytes(8, function (v) { v.setBigInt64(0, BigInt(value), false); });
            case T.FLOAT: return numBytes(4, function (v) { v.setFloat32(0, value, false); });
            case T.DOUBLE: return numBytes(8, function (v) { v.setFloat64(0, value, false); });
            case T.BYTE_ARRAY: {
                const body = value instanceof Uint8Array ? value : Uint8Array.from(value || []);
                return join([numBytes(4, function (v) { v.setInt32(0, body.length, false); }), body]);
            }
            case T.STRING: return strBytes(value == null ? '' : value);
            case T.LIST: {
                const items = (value.items || []).map(function (item) {
                    const payload = (item && typeof item === 'object' && typeof item.t === 'number' && 'v' in item) ? item.v : item;
                    return writePayload(value.et, payload);
                });
                return join([Uint8Array.of(value.et),
                    numBytes(4, function (v) { v.setInt32(0, items.length, false); })].concat(items));
            }
            case T.COMPOUND:
                return join((value || []).map(function (field) {
                    return join([Uint8Array.of(field.t), strBytes(field.n || ''), writePayload(field.t, field.v)]);
                }).concat([Uint8Array.of(T.END)]));
            case T.INT_ARRAY: {
                const items = value || [];
                return join([numBytes(4, function (v) { v.setInt32(0, items.length, false); })].concat(items.map(function (item) {
                    return numBytes(4, function (v) { v.setInt32(0, item | 0, false); });
                })));
            }
            case T.LONG_ARRAY: {
                const items = value || [];
                return join([numBytes(4, function (v) { v.setInt32(0, items.length, false); })].concat(items.map(function (item) {
                    return numBytes(8, function (v) { v.setBigInt64(0, BigInt(item), false); });
                })));
            }
            default: throw new Error('无法写回 NBT 类型 ' + type);
        }
    }

    /** Root compound with an empty name, i.e. what a .mca entry holds. */
    function write(tag) {
        return join([Uint8Array.of(tag.t), strBytes(tag.n || ''), writePayload(tag.t, tag.v)]);
    }

    function child(compound, name) {
        if (!Array.isArray(compound)) return undefined;
        for (let i = 0; i < compound.length; i++) if (compound[i].n === name) return compound[i];
        return undefined;
    }

    function ensureChild(compound, name, type, empty) {
        let tag = child(compound, name);
        if (!tag) {
            tag = { t: type, n: name, v: empty };
            compound.push(tag);
        }
        return tag;
    }

    function removeChild(compound, name) {
        for (let i = 0; i < compound.length; i++) {
            if (compound[i].n === name) { compound.splice(i, 1); return true; }
        }
        return false;
    }

    function str(compound, name) {
        const c = child(compound, name);
        return c && c.t === T.STRING ? c.v : undefined;
    }

    function num(compound, name) {
        const c = child(compound, name);
        if (!c) return undefined;
        if (c.t === T.LONG) return Number(c.v);
        if (c.t === T.BYTE || c.t === T.SHORT || c.t === T.INT || c.t === T.FLOAT || c.t === T.DOUBLE) return c.v;
        return undefined;
    }

    return { T, read, readRoot, write, writePayload, child, ensureChild, removeChild, str, num };
});