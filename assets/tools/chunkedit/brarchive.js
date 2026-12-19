/* 读 Bedrock 的 .brarchive 封装包（Mojang 从 1.21.x 起用来把资源包里的文件裹进一个二进制容器；
 * 1.26.40 正式版之后游戏自带的原版资源包大量改用这个格式，贴图也在里面）
 *
 * 格式：
 *   0        8   魔数 7D 27 25 B1 A0 52 70 26
 *   8        4   条目数（小端）
 *   12       4   版本（小端）
 *   16       S×N 条目表，每项一条：
 *                 1 字节  名称长度
 *                 名称（UTF-8，不足补 0）
 *                 4 字节  数据偏移（相对数据块起点，小端）
 *                 4 字节  数据长度（小端）
 *   16+S×N   ...  数据块，各条目内容首尾相接
 *
 * 这里的实现做了几处加固，不再是"照着一个假设硬解"：
 *   1. 每项多少字节不写死 —— 256 是常见值，但版本不同可能是 128/192/320/512，
 *      用"表内名字长度合法 + 偏移不越界 + 数据区装得下"几条硬条件去试，能过哪套用哪套；
 *   2. 名字按 UTF-8 解，中文/俄文包名不会变乱码；
 *   3. 某个条目的偏移/长度坏掉只跳过它自己，不会让整个包作废；
 *   4. 长度字段写 0 的，用"下一条的偏移"（最后一条用文件末尾）反推；
 *   5. 条目内容本身就是封装包的（嵌套），会再展开一层，最多三层；
 *   6. 单独开放 parseIndex()：只要头和条目表，几百 MB 的包不必整个读进内存也能列清单。
 *
 * 一个资源包被封装后通常长这样：
 *   __brarchive/textures.brarchive       → 解出来是 textures/... 下的文件
 *   __brarchive/__root__.brarchive       → 解出来是包根目录的文件
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.MCBE = root.MCBE || {}).BrArchive = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const MAGIC = [0x7d, 0x27, 0x25, 0xb1, 0xa0, 0x52, 0x70, 0x26];
  const SIZES = [256, 512, 320, 192, 128, 96, 64];
  const MAX_DEPTH = 3;

  function hasMagic(bytes) {
    if (!bytes || bytes.length < 16) return false;
    for (let i = 0; i < 8; i++) if (bytes[i] !== MAGIC[i]) return false;
    return true;
  }

  let utf8 = null;
  try { if (typeof TextDecoder !== 'undefined') utf8 = new TextDecoder('utf-8', { fatal: false }); } catch (e) { utf8 = null; }

  function decodeName(bytes, from, len) {
    const seg = bytes.subarray ? bytes.subarray(from, from + len) : bytes.slice(from, from + len);
    if (utf8) {
      try { return utf8.decode(seg).replace(/\u0000+$/, ''); } catch (e) { }
    }
    let s = '';
    for (let i = 0; i < seg.length; i++) {
      const c = seg[i];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  function u32(bytes, p) {
    return (bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24)) >>> 0;
  }

  /* 按某套"每项 S 字节"去读条目表并打分。
   * 不能"能用就用"——错的每项尺寸也能凑出几条像样的记录，所以全部候选都试一遍，
   * 谁的分最高用谁（有效条目比例、偏移是否互不相同、长度是否真读出东西）。 */
  function trySize(bytes, count, version, S, fileLen) {
    const tableStart = 16;
    const dataStart = tableStart + count * S;
    if (dataStart > fileLen) return null;
    const nameMax = S - 9;
    if (nameMax < 1) return null;
    const entries = [];
    let bad = 0;
    for (let i = 0; i < count; i++) {
      const p = tableStart + i * S;
      const nameLen = bytes[p];
      if (nameLen === 0 || nameLen > nameMax) { bad++; continue; }
      const name = decodeName(bytes, p + 1, nameLen);
      /* 名字里出现控制字符，说明这一套排布是错的 */
      if (!name || /[\u0000-\u001f]/.test(name)) { bad++; continue; }
      const off = u32(bytes, p + S - 8);
      const len = u32(bytes, p + S - 4);
      if (off > fileLen) { bad++; continue; }
      entries.push({ name: name.replace(/\\/g, '/'), off: off, len: len });
    }
    if (!entries.length) return null;

    const dataLen = fileLen - dataStart;
    let offSet = new Set();
    let lenSum = 0;
    for (let i = 0; i < entries.length; i++) {
      offSet.add(entries[i].off);
      lenSum += entries[i].len;
    }
    const validRatio = entries.length / count;
    const uniqRatio = offSet.size / entries.length;
    let score = validRatio * 0.55 + uniqRatio * 0.3;
    if (lenSum > 0) score += 0.15;
    if (dataLen < lenSum) score -= 0.25;                  /* 数据区装不下，基本可以否掉 */
    if (score < 0.85) return null;

    const byOff = entries.slice().sort(function (a, b) { return a.off - b.off; });
    for (let i = 0; i < byOff.length; i++) {
      const e = byOff[i];
      const end = (i + 1 < byOff.length) ? byOff[i + 1].off : dataLen;
      if (e.len <= 0) e.len = Math.max(0, end - e.off);
      if (e.off + e.len > dataLen) e.len = Math.max(0, dataLen - e.off);
    }
    return { count: count, version: version, entrySize: S, dataStart: dataStart, entries: entries, score: score };
  }

  /* 只解头部 + 条目表；bytes 至少要包含 16 + count*entrySize 字节 */
  function parseIndex(bytes, fileLen) {
    if (!hasMagic(bytes)) throw new Error('不是 .brarchive（文件头不对）');
    const total = fileLen || bytes.length;
    const count = u32(bytes, 8);
    const version = u32(bytes, 12);
    if (count <= 0 || count > 200000) throw new Error('条目数异常：' + count);
    let best = null;
    for (let k = 0; k < SIZES.length; k++) {
      const S = SIZES[k];
      if (16 + count * S > bytes.length) continue;
      const r = trySize(bytes, count, version, S, total);
      if (r && (!best || r.score > best.score)) best = r;
    }
    if (best) return best;
    throw new Error('条目表读不出来（文件长 ' + total + '，条目数 ' + count + '）');
  }

  /* 解一个完整的 .brarchive，返回 Map<条目名, Uint8Array> */
  function read(bytes, fileLen) {
    const idx = parseIndex(bytes, fileLen || bytes.length);
    const out = new Map();
    const dataStart = idx.dataStart;
    for (let i = 0; i < idx.entries.length; i++) {
      const e = idx.entries[i];
      if (e.len <= 0) continue;
      const from = dataStart + e.off;
      if (from < 0 || from + e.len > bytes.length) continue;
      out.set(e.name, bytes.subarray(from, from + e.len));
    }
    return { version: idx.version, entrySize: idx.entrySize, entries: out };
  }

  function list(bytes, fileLen) {
    return parseIndex(bytes, fileLen || bytes.length).entries.map(function (e) { return e.name; });
  }

  function findArchives(files) {
    const out = [];
    files.forEach(function (data, name) {
      if (/\.brarchive$/i.test(name)) out.push(name);
    });
    return out;
  }

  /* 封装包本体 + 里面的条目名 → 这条在包里的完整路径。
   * 不能只看文件名：同一个 textures.brarchive 里，
   *   blocks/stone.png      要拼成 vanilla/textures/blocks/stone.png
   *   terrain_texture.json  要拼成 vanilla/textures/terrain_texture.json
   * 而 blocks.brarchive 里的 blocks.json 只需要 vanilla/blocks.json。 */
  const ROOTNAMES = /^(root|__root__|main|all)$/i;
  const DIRNAMES = /^(textures|blocks|sounds|fonts|font|renderer|ui|texts|models|particles|animations|animation_controllers|entity|attachables|materials|shaders|splashes|lighting|fogs|items)$/i;

  function baseOf(name, entry) {
    const rel = name.replace(/\/?__brarchive\//gi, '/').replace(/^\/+/, '').replace(/\.(brarchive|mcpatch|bin|dat)$/i, '');
    const sl = rel.lastIndexOf('/');
    const dir = sl >= 0 ? rel.slice(0, sl) : '';
    const fn = sl >= 0 ? rel.slice(sl + 1) : rel;
    const e = String(entry || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const fnLower = fn.toLowerCase();
    if (ROOTNAMES.test(fn)) return dir;
    if (e.toLowerCase().indexOf(fnLower + '/') === 0) return dir;       /* 条目自己带这一层 */
    /* 条目名和封装名是同一个东西（manifest.brarchive 里的 manifest.json）→ 直接放同层 */
    if (e.indexOf('/') < 0 && e.replace(/\.[^.]+$/, '').toLowerCase() === fnLower) return dir;
    return dir ? dir + '/' + fn : fn;
  }

  function join(base, entry) {
    const n = String(entry || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!base) return n;
    if (n === base || n.indexOf(base + '/') === 0) return n;
    return base.replace(/\/+$/, '') + '/' + n;
  }

  /* 把一个已经解开的 zip（Map<name, bytes>）里的封装包全部展开；
   * 嵌套封装再展开，最多 MAX_DEPTH 层。 */
  function expand(files) {
    const out = new Map();
    const stats = { archives: 0, entries: 0, failed: 0, nested: 0 };
    files.forEach(function (data, name) {
      if (!/\.(brarchive|mcpatch)$/i.test(name)) out.set(name, data);
    });

    function pushTree(bytes, name, depth) {
      let res;
      try { res = read(bytes); } catch (e) { stats.failed++; return; }
      stats.archives++;
      res.entries.forEach(function (content, entry) {
        const full = join(baseOf(name, entry), entry);
        if (depth < MAX_DEPTH && /\.(brarchive|mcpatch)$/i.test(full) && hasMagic(content)) {
          stats.nested++;
          pushTree(content, full, depth + 1);
          return;
        }
        out.set(full, content);
        stats.entries++;
      });
    }

    files.forEach(function (data, name) {
      if (!/\.(brarchive|mcpatch)$/i.test(name)) return;
      pushTree(data, name, 1);
    });
    return { files: out, stats: stats };
  }

  /* 直接给一个封装包（用户单挑出来的那种），补一层目录猜测 */
  function readLoose(bytes, hintPrefix) {
    const res = read(bytes);
    const out = new Map();
    res.entries.forEach(function (content, entry) {
      out.set(hintPrefix ? hintPrefix + '/' + entry : entry, content);
    });
    return out;
  }

  return {
    hasMagic: hasMagic,
    parseIndex: parseIndex,
    read: read,
    list: list,
    expand: expand,
    findArchives: findArchives,
    readLoose: readLoose,
    baseOf: baseOf,
    MAGIC: MAGIC,
  };
});