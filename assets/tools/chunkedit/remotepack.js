/* 官方示例资源包（在线补图） (Official sample resource pack (online gap filling))
 *
 * 为什么要有这个：（* Why this exists:）
 *   真机上的安装包 1.26 之后把贴图封进 .brarchive，各家渠道的包结构还不一样，（* On real devices, install packages after 1.26 seal textures in .brarchive and pack structures differ by channel,）
 *   本机拆包偶尔只能捞到几十张零碎图 —— 方块名对不上，3D 预览就只剩替代色。（* so unpacking locally sometimes yields only tens of scattered images -- names do not match and the 3D preview is left with substitute colours.）
 *   这时候不该让用户去折腾解包：Mojang 自己在公开仓库里放了一份官方示例资源包（* Users should not have to fight with unpacking: Mojang publishes an official sample resource pack）
 *   （bedrock-samples / resource_pack），方块贴图、terrain_texture.json、blocks.json（* (bedrock-samples / resource_pack) containing block textures, terrain_texture.json and blocks.json,）
 *   全都在，可以直接按名字取那一张。（* so the right image can be fetched by name.）
 *
 * 做法：（* Approach:）
 *   1. 先取三分清单（terrain / blocks / flipbook），几十 KB，一次就够；（* 1. fetch the three manifests first (terrain / blocks / flipbook), a few tens of KB, once;）
 *   2. 把清单里出现的每张贴图登记成「按需下载」的懒加载项；（* 2. register every texture mentioned in them as a lazy "download on demand" entry;）
 *   3. 只有 3D 预览真的用到某个方块时，才去下那一张 16×16 的小图，存起来下次直接用。（* 3. fetch a 16x16 image only when the 3D preview actually uses that block, and store it for next time.）
 *   —— 一个方块一张图，通常几百字节，几十个方块也就几十 KB，不碰用户流量。（* -- one image per block, usually a few hundred bytes; dozens of blocks is a few tens of KB, no real data use.）
 *
 * 取不到网（离线）就安静地返回 null，让上层继续用本地包，不报错、不卡界面。（* Offline or unreachable: return null quietly and let the caller keep using local packs, with no error and no frozen UI.）
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.MCBE = root.MCBE || {}).RemotePack = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  /* 三个都能出图，谁快用谁；前面的被墙/超时就自动换下一个 (Any of the three can serve an image; the fastest wins, and a blocked or timed-out one is skipped automatically) */
  /* 国内能通的放前面：jsDelivr 的国内节点 → 加速代理 → 原始地址 → 其它 CDN。 (Reachable ones in China go first: jsDelivr's China node -> an acceleration proxy -> the original address -> other CDNs.)
     安卓端再叠一层原生 HTTP（不受 WebView 跨域限制），两边都不通才认输。（Android adds a native HTTP layer (free of WebView CORS limits) and gives up only when both fail.） */
  const R = 'Mojang/bedrock-samples';
  const RAW = 'https://raw.githubusercontent.com/' + R + '/main/';
  const BASES = [
    'https://gcore.jsdelivr.net/gh/' + R + '@main/',
    'https://cdn.jsdelivr.net/gh/' + R + '@main/',
    'https://fastly.jsdelivr.net/gh/' + R + '@main/',
    'https://gh-proxy.com/' + RAW,
    'https://ghfast.top/' + RAW,
    RAW,
    'https://cdn.statically.io/gh/' + R + '/main/',
  ];
  const ROOT = 'resource_pack/';
  const NAME = '官方示例资源包（在线）';

  const DB_NAME = 'mctoolbox-remote';
  const DB_STORE = 'tex';

  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (res) {
      try {
        const rq = indexedDB.open(DB_NAME, 1);
        rq.onupgradeneeded = function () {
          const d = rq.result;
          if (!d.objectStoreNames.contains(DB_STORE)) d.createObjectStore(DB_STORE);
        };
        rq.onsuccess = function () { res(rq.result); };
        rq.onerror = function () { res(null); };
      } catch (e) { res(null); }
    });
    return dbp;
  }

  async function idbGet(key) {
    const d = await db();
    if (!d) return null;
    return new Promise(function (res) {
      try {
        const t = d.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(key);
        t.onsuccess = function () { res(t.result ? new Uint8Array(t.result) : null); };
        t.onerror = function () { res(null); };
      } catch (e) { res(null); }
    });
  }

  async function idbPut(key, bytes) {
    const d = await db();
    if (!d) return;
    try {
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      d.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE).put(buf, key);
    } catch (e) { }
  }

  /* 一个相对路径，按 BASE 顺序试。 (A relative path, tried in BASE order.)
     404 说明这个文件确实没有 —— 立刻停，别把三个源都试一遍白等十几秒；（A 404 means the file really is absent -- stop at once instead of trying three sources and waiting ten-odd seconds;）
     只有网络/证书这类错误才换下一个源。（only network or certificate errors move on to the next source.） */
  /* 安卓原生桥的 HTTP：WebView 里 fetch 被跨域/系统策略掐掉时走这条 (HTTP through the Android native bridge: for when fetch is blocked by CORS or system policy in the WebView) */
  async function nativeGet(url, ms) {
    const ex = root.McExt;
    const call = root.__mcCall || root.mcCall;
    if (!ex || !ex.httpGet || typeof call !== 'function') return null;
    try {
      const r = await call('httpGet', [url, String(ms || 8000)], (ms || 8000) + 4000);
      if (!r || r.charAt(0) === '!') return null;
      const bin = atob(r);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out.length > 8 ? out : null;
    } catch (e) { return null; }
  }

  async function fetchBytes(rel, ms) {
    const wait = ms || 6000;
    for (let i = 0; i < BASES.length; i++) {
      let ac = null;
      let tm = 0;
      try {
        if (typeof AbortController === 'function') { ac = new AbortController(); tm = setTimeout(function () { ac.abort(); }, wait); }
        const r = await fetch(BASES[i] + encodeURI(rel), ac ? { signal: ac.signal, cache: 'force-cache' } : { cache: 'force-cache' });
        if (tm) { clearTimeout(tm); tm = 0; }
        if (r && r.ok) {
          const b = new Uint8Array(await r.arrayBuffer());
          if (b.length > 8) return b;
          return null;
        }
        if (r && r.status >= 400 && r.status < 500) return null;   /* 没这个文件，换源也没用 (Without this file, switching sources is pointless) */
      } catch (e) {
        if (tm) { clearTimeout(tm); tm = 0; }
      }
      /* fetch 走了没成：先试原生 HTTP，再换源 (fetch failed: try native HTTP first, then switch source) */
      const nb = await nativeGet(BASES[i] + encodeURI(rel), wait);
      if (nb) return nb;
    }
    return null;
  }

  function dec(b) { return new TextDecoder('utf-8').decode(b); }

  /* 官方这几份清单开头带 // 注释，标准 JSON.parse 会直接炸，先剥掉 (the official manifests start with // comments that break a standard JSON.parse, so strip them first) */
  function parseJson(text) {
    const clean = String(text)
      .replace(/^\uFEFF/, '')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/\/\/[^\n"']*$/gm, '');
    return JSON.parse(clean);
  }

  function pathsFromTerrain(json) {
    const out = [];
    const data = (json && json.texture_data) || {};
    Object.keys(data).forEach(function (k) {
      const e = data[k];
      if (!e) return;
      let list = e.textures !== undefined ? e.textures : e;
      if (typeof list === 'string') list = [list];
      if (!Array.isArray(list)) return;
      list.forEach(function (t) {
        if (typeof t === 'string') out.push(t);
        else if (t && typeof t === 'object' && t.path) out.push(t.path);
      });
    });
    return out;
  }

  function pathsFromFlip(json) {
    const out = [];
    if (Array.isArray(json)) {
      json.forEach(function (f) { if (f && f.flipbook_texture) out.push(f.flipbook_texture); });
    }
    return out;
  }

  /* 同时最多开几条连接：手机弱网一口气发几十个请求只会更慢 (Cap concurrent connections: dozens of requests at once on a weak mobile link only gets slower) */
  const PARA = 6;
  let running = 0;
  const waiters = [];
  async function slot() {
    if (running < PARA) { running++; return; }
    await new Promise(function (r) { waiters.push(r); });
    running++;
  }
  function free() {
    running--;
    const n = waiters.shift();
    if (n) n();
  }

  /* 下不下来的就记住，别每次重试（树莓派网速的手机上重试只会更卡） (Remember failures instead of retrying every time (retrying on a slow link only makes things worse)) */
  const dead = new Set();
  const stats = { get: 0, ok: 0, miss: 0 };
  let mapRef = null;

  /* 单张图：先看本地仓库，没有再下 (A single image: check the local store first, download otherwise) */
  async function tile(pathNoExt) {
    if (dead.has(pathNoExt)) return null;
    const key = pathNoExt + '.png';
    const hit = await idbGet(key);
    if (hit && hit.length > 8) return hit;
    await slot();
    let b = null;
    try { b = await fetchBytes(ROOT + key, 5000); } finally { free(); }
    stats.get++;
    if (b) { stats.ok++; idbPut(key, b); }
    else {
      stats.miss++; dead.add(pathNoExt);
      /* 这个文件官方仓库里没有：把它从文件表里摘掉， (This file is missing from the official repo: drop it from the file table,)
         下次拼图集就会退到别的候选名（比如 leaves_oak_opaque） */
      if (mapRef && mapRef.has(key)) mapRef.delete(key);
    }
    return b;
  }

  let builtP = null;
  /* 造一份「文件名 → 懒加载字节」的表，交给 ResPack 当普通资源包解析 (Build a "file name -> lazy bytes" table and hand it to ResPack as an ordinary resource pack) */
  function files(onStep) {
    if (builtP) return builtP;
    builtP = (async function () {
      const say = function (t) { try { if (onStep) onStep(t); } catch (e) { } };
      say('取官方清单…');
      const terrB = await fetchBytes(ROOT + 'textures/terrain_texture.json', 12000);
      if (!terrB) return null;
      const blocksB = await fetchBytes(ROOT + 'blocks.json', 12000);
      const flipB = await fetchBytes(ROOT + 'textures/flipbook_textures.json', 12000);

      let terr = null, blocks = null, flip = null;
      try { terr = parseJson(dec(terrB)); } catch (e) { terr = null; }
      if (!terr) return null;
      try { blocks = blocksB ? parseJson(dec(blocksB)) : null; } catch (e) { blocks = null; }
      try { flip = flipB ? parseJson(dec(flipB)) : null; } catch (e) { flip = null; }

      const map = new Map();
      map.set('textures/terrain_texture.json', terrB);
      if (blocksB && blocks) map.set('blocks.json', blocksB);
      if (flipB && flip) map.set('textures/flipbook_textures.json', flipB);

      const seen = new Set();
      const add = function (p) {
        if (!p) return;
        const clean = String(p).replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.(png|tga)$/i, '');
        if (!clean || seen.has(clean)) return;
        seen.add(clean);
        /* 1.26 的树叶有两套图（不透明/半透明），清单里只写老名字的那套， (1.26 leaves have two sets of images (opaque / translucent) and the manifest only lists the old names,)
           把 _opaque 也登记上 —— 真用到时下得到，下不到就当没有 */
        if (/leaves/i.test(clean) && !/_opaque$/i.test(clean) && !seen.has(clean + '_opaque')) {
          seen.add(clean + '_opaque');
          map.set(clean + '_opaque.png', { lazy: async function () { return await tile(clean + '_opaque'); } });
        }
        map.set(clean + '.png', {
          lazy: async function () {
            const b = await tile(clean);
            if (!b) return null;
            /* 只留方块贴图，其它杂项（模型图、UI）下载失败就跳过 (keep only block textures; other odds and ends (model images, UI) are skipped when the download fails) */
            return b;
          },
        });
      };
      pathsFromTerrain(terr).forEach(add);
      pathsFromFlip(flip).forEach(add);
      say('清单 ' + seen.size + ' 张');
      mapRef = map;
      return map;
    })();
    return builtP;
  }

  async function open(onStep) {
    const rp = root.MCBE && root.MCBE.ResPack;
    if (!rp) return null;
    const map = await files(onStep);
    if (!map) return null;
    return rp.openFromFiles(map, NAME);
  }

  function reset() { builtP = null; }

  return { open: open, files: files, reset: reset, stats: function () { return { get: stats.get, ok: stats.ok, miss: stats.miss, dead: dead.size }; }, NAME: NAME };
});