/* 区块编辑器：读一个基岩存档，按区块画地表/切层图，可以就地换方块。 (Chunk editor: reads a Bedrock save, draws surface / slice maps per chunk and can replace blocks in place.)
 * 编辑只写进内存，保存时由 Save.build 往 db 日志追加一条批次并回读核对，（* Edits stay in memory; on save, Save.build appends one batch to the db journal and reads it back to verify,）
 * 原档不动，产出 <名字>-edited.mcworld。（* leaving the original untouched and producing <name>-edited.mcworld.） */
(function () {
  'use strict';
  const $ = function (id) { return document.getElementById(id); };
  const Names = window.MCBE.BlockNames;
  const Edit = window.MCBE.ChunkEdit;

  const DIMS = { 0: '主世界', 1: '下界', 2: '末地' };
  const state = {
    session: null,
    chunks: [],
    current: null,
    cache: new Map(),      /* "dim:x:z" -> { records: Map, decoded: Map, failed: Map } */
    mode: 'top',
    y: 64,
    picked: 'minecraft:stone',
    history: [],
    batch: [],          /* 批量操作：{kind, chunk, parts:[decoded], snapshot:[]} (Batch operations: {kind, chunk, parts:[decoded], snapshot:[]}) */
    abort: null,
    cells: [],
    java: false,          /* 当前打开的是 Java 存档（region/.mca）还是基岩（LevelDB） (Whether the open file is a Java save (region/.mca) or Bedrock (LevelDB)) */
  };

  if (window.parent && window.parent !== window) document.body.classList.add('embedded');
  try { window.__mcbe = { state: state }; } catch (e) { }

  function dimName(dim) { return DIMS[dim] || ('维度 ' + dim); }

  function status(text) { $('state').textContent = text; }

  /* ---------------- 打开存档 ---------------- (---------------- opening a save ----------------) */
  async function openFile(file, jump) {
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    return openBytes(file.name, bytes, jump);
  }

  /* 基岩存档（db 目录）和 Java 存档（region 里的 .mca）走两条读法， (Bedrock saves (the db folder) and Java saves (.mca under region) use two different readers,)
     但交回来的 session 长得一模一样：chunks + sections.parts + build()。（but the session handed back looks exactly the same: chunks + sections.parts + build().）
     parts 里装的是基岩 v9 子区块字节，所以编辑逻辑一套就够。（parts holds Bedrock v9 subchunk bytes, so one editing path is enough.） */
  async function openSession(name, bytes, report) {
    const lower = String(name || '').toLowerCase();
    const JavaEdit = window.MCBE.JavaEdit;
    if (JavaEdit && lower.endsWith('.zip')) {
      let files = null;
      try { files = await window.MCBE.Zip.unzip(bytes); } catch (e) { files = null; }
      if (files && JavaEdit.isJavaWorld(files)) {
        $('plabel').textContent = 'Java 存档，读 region…';
        return JavaEdit.openJavaWorld(files, name, {
          signal: state.abort.signal,
          onProgress: function (info) {
            const done = info.done || 0;
            $('plabel').textContent = 'Java region：已读 ' + done + ' 个区块，现有 ' + (info.chunks || 0) + ' 个';
            $('pfill').style.width = Math.min(95, 10 + done * 0.6) + '%';
          },
        });
      }
    }
    return window.MCBE.openBuffer(name, bytes, { signal: state.abort.signal, onProgress: report });
  }

  async function openBytes(name, bytes, jump) {
    $('openZone').querySelector('.drop').hidden = true;
    $('progress').hidden = false;
    $('pfill').style.width = '6%';
    $('plabel').textContent = '读取 ' + name + '…';
    state.abort = new AbortController();
    status('读取中：' + name);
    try {
      const report = function (info) {
        const label = window.MCBE.LevelDB.describeProgress(info);
        $('plabel').textContent = label;
        const total = info.total || 0;
        const part = total ? Math.min(1, (info.done || 0) / total) : 0.15;
        $('pfill').style.width = Math.round(6 + part * 90) + '%';
      };
      const session = await openSession(name, bytes, report);
      state.java = !!(session && session.java);
      state.session = session;
      state.chunks = (session.chunks || []).slice();
      rebuildChunkIndex();
      worldCache.clear();
      world.cx = null; world.cz = null;
      state.cache.clear();
      state.history = [];
      $('progress').hidden = true;
      $('workspace').hidden = false;
      $('chunkCount').textContent = state.chunks.length + ' 个';
      status(name + ' · ' + state.chunks.length + ' 个区块');
      renderChunks();
      updateEditState();
      showWorldInfo();
      const wanted = jump && jump.x !== null && jump.x !== undefined
        ? state.chunks.find(function (c) { return c.x === (jump.x | 0) && c.z === (jump.z | 0) && (c.dim | 0) === 0; })
          || state.chunks.find(function (c) { return c.x === (jump.x | 0) && c.z === (jump.z | 0); })
        : null;
      if (jump && jump.y !== null && jump.y !== undefined) {
        state.mode = 'layer';
        state.y = jump.y | 0;
        $('mode').value = 'layer';
        $('yField').hidden = false;
        $('y').value = String(state.y);
        $('yOut').textContent = String(state.y);
      }
      const target = wanted || state.chunks[0];
      if (target) selectChunk(target);
      /* 打开存档先给世界总览：一眼看到整个世界的区块分布，再点进单个区块 (Opening a save first shows a world overview -- the chunk layout of the whole world at a glance -- then a single chunk) */
      if (!(jump && jump.x !== null && jump.x !== undefined)) {
        state.mode = 'world';
        $('mode').value = 'world';
        $('yField').hidden = true;
        const lim = worldLimit();
        world.cx = lim.bounds.minX;
        world.cz = lim.bounds.minZ;
        worldCache.clear();
        $('viewTitle').textContent = '世界总览 · 4×4 区块一屏';
        syncWorldNav();
        render();
      }
    } catch (e) {
      $('progress').hidden = true;
      $('openZone').querySelector('.drop').hidden = false;
      status('打开失败');
      $('plabel').textContent = (e && e.message) || String(e);
      $('progress').hidden = false;
      $('pfill').style.width = '0';
    }
  }

  /* ---------------- 区块列表 ---------------- (---------------- chunk list ----------------) */
  function chunkKey(chunk) { return chunk.dim + ':' + chunk.x + ':' + chunk.z; }

  function partsOf(chunk) {
    const group = state.session.sections && state.session.sections.get(chunkKey(chunk));
    return group && group.parts ? group.parts.size : 0;
  }

  function renderChunks() {
    const box = $('chunkList');
    const query = $('q').value.trim().replace(/\s+/g, '');
    const dims = [];
    state.chunks.forEach(function (chunk) {
      if (dims.indexOf(chunk.dim) < 0) dims.push(chunk.dim);
    });
    dims.sort(function (a, b) { return a - b; });
    const html = [];
    dims.forEach(function (dim) {
      const rows = state.chunks.filter(function (chunk) { return chunk.dim === dim; }).sort(function (a, b) {
        return a.z - b.z || a.x - b.x;
      });
      const shown = rows.filter(function (chunk) {
        if (!query) return true;
        const text = chunk.x + ',' + chunk.z;
        return text.indexOf(query) >= 0 || String(chunk.x) === query || String(chunk.z) === query;
      });
      if (!shown.length) return;
      html.push('<div class="dim-title">' + dimName(dim) + ' · ' + rows.length + ' 个区块</div>');
      shown.forEach(function (chunk) {
        const on = state.current && chunkKey(state.current) === chunkKey(chunk) ? ' on' : '';
        html.push('<div class="chunk-row' + on + '" data-key="' + chunkKey(chunk) + '">' +
          '<span>区块 (' + chunk.x + ',' + chunk.z + ')</span>' +
          '<span class="spacer"></span>' +
          '<span class="muted">' + partsOf(chunk) + ' 段</span></div>');
      });
    });
    box.innerHTML = html.join('') || '<div class="dim-title">没有匹配的区块</div>';
  }

  $('chunkList').addEventListener('click', function (event) {
    const row = event.target.closest('.chunk-row');
    if (!row) return;
    const key = row.dataset.key;
    const chunk = state.chunks.find(function (item) { return chunkKey(item) === key; });
    if (chunk) selectChunk(chunk);
  });
  $('q').addEventListener('input', renderChunks);

  function selectChunk(chunk) {
    state.current = chunk;
    state.cells = [];
    $('viewTitle').textContent = dimName(chunk.dim) + ' · 区块 (' + chunk.x + ',' + chunk.z + ')';
    /* 换了区块，3D 体积要重读 (Switching chunks requires reloading the 3D volume) */
    if (typeof V3 !== 'undefined') { V3.volume = null; V3.cx = null; V3.cz = null; }
    renderChunks();
    render();
  }

  /* ---------------- 区块数据 ---------------- (---------------- chunk data ----------------) */
  /* 子区块的键是确定的：x(4) z(4) [dim(4)] 0x2f sub(1)。 (Subchunk keys are deterministic: x(4) z(4) [dim(4)] 0x2f sub(1).)
     openBuffer 为了读文字把子区块挡在 records 之外，但 sections 里留着原始字节，（openBuffer keeps subchunks out of records for text reading, but sections holds the raw bytes,）
     所以这里按键格式自己拼键，写回时正好覆盖同一条记录。（so keys are assembled here from the key format and the write-back overwrites the same record.） */
  function terrainKey(chunk, sub) {
    const dim = chunk.dim || 0;
    const size = dim ? 14 : 10;
    const key = new Uint8Array(size);
    const view = new DataView(key.buffer);
    view.setInt32(0, chunk.x, true);
    view.setInt32(4, chunk.z, true);
    let at = 8;
    if (dim) { view.setInt32(8, dim, true); at = 12; }
    key[at] = 47;
    key[at + 1] = sub & 0xff;
    return key;
  }

  function terrainRecords(chunk) {
    const id = chunkKey(chunk);
    if (state.cache.has(id)) return state.cache.get(id);
    const group = state.session.sections && state.session.sections.get(id);
    const records = new Map();
    if (group && group.parts) {
      group.parts.forEach(function (bytes, sub) {
        const rec = { key: terrainKey(chunk, sub), value: bytes, tags: [], dirty: false, terrain: true };
        records.set(sub, rec);
        if (state.session.records && state.session.records.indexOf(rec) < 0) state.session.records.push(rec);
      });
    }
    const entry = { records: records, decoded: new Map(), failed: new Map(), version: group ? group.version : null };
    state.cache.set(id, entry);
    return entry;
  }

  function decodedAt(chunk, sub) {
    const entry = terrainRecords(chunk);
    if (entry.decoded.has(sub)) return entry.decoded.get(sub);
    if (entry.failed.has(sub)) return null;
    const rec = entry.records.get(sub);
    if (!rec) { entry.failed.set(sub, '没有这一段'); return null; }
    try {
      const decoded = Edit.decode(rec.value);
      decoded.record = rec;
      entry.decoded.set(sub, decoded);
      return decoded;
    } catch (e) {
      entry.failed.set(sub, (e && e.message) || String(e));
      return null;
    }
  }

  /* ---------------- 绘制 ---------------- (---------------- drawing ----------------) */
  const CELL = 32;

  /* ================= 世界总览：4×4 区块一屏 ================= (================= world overview: 4x4 chunks per screen =================) */
  const WORLD_N = 4;                 /* 一屏 4×4 个区块 (4x4 chunks per screen) */
  const WORLD_CELL = 8;              /* 每个方块 8px → 64 格 = 512px (8px per block -> 64 cells = 512px) */
  const WORLD_PX = 16 * WORLD_N * WORLD_CELL;
  const world = { cx: null, cz: null };   /* 屏幕左上角区块坐标 (Chunk coordinate at the top-left corner) */
  const worldCache = new Map();           /* "x:z" -> sample 结果 ("x:z" -> sample result) */
  let chunkIndex = new Map();             /* "x:z" -> chunk */

  function rebuildChunkIndex() {
    chunkIndex = new Map();
    state.chunks.forEach(function (c) { chunkIndex.set(c.x + ':' + c.z, c); });
  }

  function worldBounds() {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    state.chunks.forEach(function (c) {
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.z < minZ) minZ = c.z;
      if (c.z > maxZ) maxZ = c.z;
    });
    if (!isFinite(minX)) return { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
    return { minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ };
  }

  function worldLimit() {
    const b = worldBounds();
    return {
      minX: b.minX, maxX: Math.max(b.minX, b.maxX - WORLD_N + 1),
      minZ: b.minZ, maxZ: Math.max(b.minZ, b.maxZ - WORLD_N + 1),
      bounds: b,
    };
  }

  function sampleOf(chunk) {
    const id = chunk.x + ':' + chunk.z;
    if (worldCache.has(id)) return worldCache.get(id);
    let out;
    try {
      out = window.MCBE.Subchunk.sample(state.session.sections.get('0:' + chunk.x + ':' + chunk.z));
    } catch (e) {
      out = { columns: null, failed: true, parts: 0, unknown: [] };
    }
    worldCache.set(id, out);
    return out;
  }

  /* 世界总览只在主世界维度画：下界/末地与主世界坐标重叠，混在一张图里会错乱 (The overview only draws the overworld dimension: the Nether and the End overlap overworld coordinates and would garble one image) */
  function worldChunks() {
    return state.chunks.filter(function (c) { return (c.dim | 0) === 0; });
  }

  function renderWorld() {
    const canvas = $('map');
    const ctx = canvas.getContext('2d');
    if (canvas.width !== WORLD_PX) { canvas.width = WORLD_PX; canvas.height = WORLD_PX; }
    const list = worldChunks();
    if (!list.length) {
      ctx.fillStyle = '#0b0f15';
      ctx.fillRect(0, 0, WORLD_PX, WORLD_PX);
      ctx.fillStyle = '#8b97a8';
      ctx.font = '15px system-ui';
      ctx.fillText('这个存档的主世界没有区块', 20, 40);
      $('pageInfo').textContent = '—';
      $('edgeInfo').textContent = '';
      return;
    }
    const lim = worldLimit();
    if (world.cx === null) { world.cx = lim.bounds.minX; world.cz = lim.bounds.minZ; }
    world.cx = Math.min(lim.maxX, Math.max(lim.minX, world.cx));
    world.cz = Math.min(lim.maxZ, Math.max(lim.minZ, world.cz));

    ctx.fillStyle = '#0b0f15';
    ctx.fillRect(0, 0, WORLD_PX, WORLD_PX);

    const counts = new Map();
    for (let gz = 0; gz < WORLD_N; gz++) {
      for (let gx = 0; gx < WORLD_N; gx++) {
        const cx = world.cx + gx;
        const cz = world.cz + gz;
        const ox = gx * 16 * WORLD_CELL;
        const oz = gz * 16 * WORLD_CELL;
        const chunk = chunkIndex.get(cx + ':' + cz);
        if (!chunk) {
          /* 世界里没有这个区块：画成斜纹，跟「未探索」区分开 (Chunk absent from the world: hatched, so it is distinguishable from "unexplored") */
          ctx.fillStyle = '#121821';
          ctx.fillRect(ox, oz, 16 * WORLD_CELL, 16 * WORLD_CELL);
          ctx.strokeStyle = 'rgba(255,255,255,.05)';
          ctx.lineWidth = 1;
          for (let d = 0; d < 16 * WORLD_CELL; d += 8) {
            ctx.beginPath(); ctx.moveTo(ox + d, oz); ctx.lineTo(ox, oz + d); ctx.stroke();
          }
          continue;
        }
        const sample = sampleOf(chunk);
        const frag = !sample.columns || sample.failed ||
          sample.columns.every(function (c) { return !c || c.unknown; });
        if (frag) {
          /* 只剩几个字节的碎片：画成斑纹 + 问号，说明「这里有数据但读不全」 (Only a few bytes of debris: speckled with a question mark, meaning "there is data here but it cannot be read fully") */
          const S = 16 * WORLD_CELL;
          ctx.fillStyle = '#2e3c4b';
          ctx.fillRect(ox, oz, S, S);
          ctx.fillStyle = 'rgba(140,175,215,.20)';
          for (let zz = 0; zz < 16; zz += 4) {
            for (let xx = (zz % 8 === 0 ? 0 : 2); xx < 16; xx += 4) {
              ctx.fillRect(ox + xx * WORLD_CELL, oz + zz * WORLD_CELL, WORLD_CELL * 2, WORLD_CELL * 2);
            }
          }
          ctx.fillStyle = 'rgba(255,255,255,.80)';
          ctx.font = 'bold 30px ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('?', ox + S / 2, oz + S / 2 + 1);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
          counts.set('__frag__', (counts.get('__frag__') || 0) + 1);
          continue;
        }
        for (let z = 0; z < 16; z++) {
          for (let x = 0; x < 16; x++) {
            const column = sample.columns ? sample.columns[z * 16 + x] : null;
            let color = '#141b25';
            if (column) {
              color = column.color;
              if (!column.unknown) counts.set(column.name, (counts.get(column.name) || 0) + 1);
            }
            ctx.fillStyle = color;
            ctx.fillRect(ox + x * WORLD_CELL, oz + z * WORLD_CELL, WORLD_CELL, WORLD_CELL);
          }
        }
      }
    }

    /* 区块分界线：每 16 格一条，比内部网格更亮更粗 (Chunk borders: one line every 16 blocks, brighter and thicker than the inner grid) */
    ctx.strokeStyle = 'rgba(150,190,255,.55)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i <= WORLD_N; i++) {
      const at = i * 16 * WORLD_CELL + 0.5;
      ctx.beginPath(); ctx.moveTo(at, 0); ctx.lineTo(at, WORLD_PX); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, at); ctx.lineTo(WORLD_PX, at); ctx.stroke();
    }
    /* 细网格 (Fine grid) */
    ctx.strokeStyle = 'rgba(255,255,255,.06)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 16 * WORLD_N; i++) {
      if (i % 16 === 0) continue;
      const at = i * WORLD_CELL + 0.5;
      ctx.beginPath(); ctx.moveTo(at, 0); ctx.lineTo(at, WORLD_PX); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, at); ctx.lineTo(WORLD_PX, at); ctx.stroke();
    }
    /* 每个区块标坐标 (Label every chunk with its coordinates) */
    ctx.font = '11px ui-monospace, monospace';
    for (let gz = 0; gz < WORLD_N; gz++) {
      for (let gx = 0; gx < WORLD_N; gx++) {
        const cx = world.cx + gx, cz = world.cz + gz;
        const ox = gx * 16 * WORLD_CELL, oz = gz * 16 * WORLD_CELL;
        const has = chunkIndex.has(cx + ':' + cz);
        ctx.fillStyle = has ? 'rgba(255,255,255,.62)' : 'rgba(255,255,255,.25)';
        ctx.fillText(cx + ',' + cz, ox + 4, oz + 13);
      }
    }

    const lim2 = worldLimit();
    $('pageInfo').textContent = '区块 ' + world.cx + '~' + (world.cx + WORLD_N - 1) +
      ' · ' + world.cz + '~' + (world.cz + WORLD_N - 1) +
      '（共 ' + list.length + ' 个）';
    const edges = [];
    if (world.cx <= lim2.minX) edges.push('西');
    if (world.cx >= lim2.maxX) edges.push('东');
    if (world.cz <= lim2.minZ) edges.push('北');
    if (world.cz >= lim2.maxZ) edges.push('南');
    $('edgeInfo').textContent = edges.length ? ('已到世界边缘：' + edges.join(' / ')) : '上下左右可以继续滑动';
    $('wLeft').disabled = world.cx <= lim2.minX;
    $('wRight').disabled = world.cx >= lim2.maxX;
    $('wUp').disabled = world.cz <= lim2.minZ;
    $('wDown').disabled = world.cz >= lim2.maxZ;
    renderLegend(counts, Names.getLocale());
  }

  function moveWorld(dx, dz) {
    const lim = worldLimit();
    const nx = Math.min(lim.maxX, Math.max(lim.minX, world.cx + dx));
    const nz = Math.min(lim.maxZ, Math.max(lim.minZ, world.cz + dz));
    if (nx === world.cx && nz === world.cz) return;
    world.cx = nx; world.cz = nz;
    renderWorld();
  }

  function worldCellAt(event) {
    const canvas = $('map');
    const rect = canvas.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width * WORLD_PX;
    const pz = (event.clientY - rect.top) / rect.height * WORLD_PX;
    if (px < 0 || pz < 0 || px >= WORLD_PX || pz >= WORLD_PX) return null;
    const gx = Math.floor(px / (16 * WORLD_CELL));
    const gz = Math.floor(pz / (16 * WORLD_CELL));
    const lx = Math.floor((px % (16 * WORLD_CELL)) / WORLD_CELL);
    const lz = Math.floor((pz % (16 * WORLD_CELL)) / WORLD_CELL);
    const cx = world.cx + gx, cz = world.cz + gz;
    const chunk = chunkIndex.get(cx + ':' + cz);
    let column = null;
    if (chunk) {
      const sample = sampleOf(chunk);
      column = sample.columns ? sample.columns[lz * 16 + lx] : null;
    }
    return { cx: cx, cz: cz, lx: lx, lz: lz, chunk: chunk, column: column };
  }

  function render() {
    const is3d = state.mode === '3d';
    const glWrap = $('glWrap');
    if (glWrap) glWrap.hidden = !is3d;
    if (is3d && $('glPackLabel') && !(V3.packs && V3.packs.length)) {
      $('glPackLabel').textContent = '材质包：未载入（灰模）';
    }
    const viewer = $('viewer');
    if (viewer) viewer.hidden = is3d;
    const ed = document.querySelector('.edit');
    if (ed) ed.hidden = is3d;
    if (is3d) { refreshGl(); autoNative(); return; }
    if (state.mode === 'world') { renderWorld(); return; }
    const canvas = $('map');
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    state.cells = new Array(256).fill(null);
    const chunk = state.current;
    if (!chunk) return;
    const locale = Names.getLocale();
    const counts = new Map();
    if (state.mode === 'top') {
      let sample = null;
      try { sample = window.MCBE.Subchunk.sample(state.session.sections.get(chunkKey(chunk))); } catch (e) { sample = null; }
      if (!sample || sample.failed) {
        ctx.fillStyle = '#11161f';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#8b97a8';
        ctx.font = '16px system-ui';
        ctx.fillText('这个区块没有可用的子区块数据', 24, 40);
      } else {
        for (let z = 0; z < 16; z++) {
          for (let x = 0; x < 16; x++) {
            const column = sample.columns[z * 16 + x];
            const color = column ? column.color : '#1a2230';
            ctx.fillStyle = color;
            ctx.fillRect(x * CELL, z * CELL, CELL, CELL);
            state.cells[z * 16 + x] = column
              ? { name: column.name, y: column.y, x: x, z: z, color: color }
              : null;
            if (column) {
              const key = column.unknown || !column.name ? '__frag__' : column.name;
              counts.set(key, (counts.get(key) || 0) + 1);
            }
          }
        }
      }
    } else {
      const sub = Math.floor(state.y / 16);
      const decoded = decodedAt(chunk, sub);
      for (let z = 0; z < 16; z++) {
        for (let x = 0; x < 16; x++) {
          let name = 'minecraft:air';
          if (decoded) name = Edit.nameAt(decoded, x, state.y & 15, z);
          const color = window.MCBE.Overview.colorFor(name) || '#1a2230';
          ctx.fillStyle = color;
          ctx.fillRect(x * CELL, z * CELL, CELL, CELL);
          state.cells[z * 16 + x] = { name: name, y: state.y, x: x, z: z, color: color };
          counts.set(name, (counts.get(name) || 0) + 1);
        }
      }
      if (!decoded) {
        const why = terrainRecords(chunk).failed.get(sub) || '这一段没有子区块';
        ctx.fillStyle = 'rgba(8,12,18,.72)';
        ctx.fillRect(0, 0, canvas.width, 44);
        ctx.fillStyle = '#ffb3a5';
        ctx.font = '13px system-ui';
        ctx.fillText('Y=' + state.y + ' 读不到：' + why, 12, 27);
      }
    }
    drawGrid(ctx, canvas);
    renderLegend(counts, locale);
  }

  function drawGrid(ctx, canvas) {
    ctx.strokeStyle = 'rgba(255,255,255,.10)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 16; i++) {
      ctx.beginPath();
      ctx.moveTo(i * CELL + 0.5, 0);
      ctx.lineTo(i * CELL + 0.5, canvas.height);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * CELL + 0.5);
      ctx.lineTo(canvas.width, i * CELL + 0.5);
      ctx.stroke();
    }
  }

  function renderLegend(counts, locale) {
    const rows = Array.from(counts.entries()).sort(function (a, b) { return b[1] - a[1]; });
    const total = rows.reduce(function (sum, row) { return sum + row[1]; }, 0) || 1;
    $('legend').innerHTML = rows.map(function (row) {
      const name = row[0];
      const isFrag = name === '__frag__';
      const color = isFrag ? '#3b4757' : (window.MCBE.Overview.colorFor(name) || '#1a2230');
      const percent = Math.round(row[1] / total * 100);
      const label = isFrag ? '碎片（只读到几个字节）' : Names.label(name, locale);
      const raw = String(name);
      const id = (isFrag || label === raw) ? '' : '<span class="id">' + escapeHtml(raw) + '</span>';
      return '<div class="item"><span class="sw" style="background:' + color + '"></span>' +
        '<span>' + escapeHtml(label) + '</span>' + id +
        '<span class="spacer"></span><span class="muted">' +
        (isFrag ? (row[1] + ' 格') : (percent + '%')) + '</span></div>';
    }).join('') || '<div class="item muted">这一层是空的</div>';
  }

  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  /* ---------------- 悬停 ---------------- (---------------- hover ----------------) */
  const map = $('map');
  function cellAt(event) {
    const rect = map.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) / rect.width * 16);
    const z = Math.floor((event.clientY - rect.top) / rect.height * 16);
    if (x < 0 || z < 0 || x > 15 || z > 15) return null;
    return { x: x, z: z, cell: state.cells[z * 16 + x] };
  }
  map.addEventListener('pointermove', function (event) {
    if (state.mode === 'world') {
      const hit = worldCellAt(event);
      const tip = $('tip');
      if (!hit) { tip.style.display = 'none'; return; }
      const wx = hit.cx * 16 + hit.lx;
      const wz = hit.cz * 16 + hit.lz;
      let text;
      if (!hit.chunk) {
        text = '未探索';
        $('hover').innerHTML = '<b>' + text + '</b><br><span class="muted">区块 (' + hit.cx + ',' + hit.cz + ') 在这个存档里不存在 · x=' + wx + ' z=' + wz + '</span>';
      } else if (!hit.column) {
        text = '没有方块数据';
        $('hover').innerHTML = '<b>' + text + '</b><br><span class="muted">区块 (' + hit.cx + ',' + hit.cz + ') · x=' + wx + ' z=' + wz + '</span>';
      } else if (hit.column.unknown) {
        text = '碎片';
        $('hover').innerHTML = '<b>碎片段</b> <span class="muted">存档只写了几个字节，读不出这一格的方块</span><br>' +
          '<span class="muted">区块 (' + hit.cx + ',' + hit.cz + ') · x=' + wx + ' z=' + wz + '</span>';
      } else {
        const label = Names.label(hit.column.name, Names.getLocale());
        text = label;
        $('hover').innerHTML = '<b>' + escapeHtml(label) + '</b> <span class="muted">' + escapeHtml(hit.column.name) + '</span><br>' +
          '<span class="muted">x=' + wx + ' y=' + hit.column.y + ' z=' + wz + ' · 区块 (' + hit.cx + ',' + hit.cz + ')</span>';
      }
      tip.textContent = text + ' · 点击进入这个区块';
      tip.style.display = 'block';
      const rect = map.getBoundingClientRect();
      tip.style.left = (event.clientX - rect.left) + 'px';
      tip.style.top = (event.clientY - rect.top) + 'px';
      return;
    }
    const hit = cellAt(event);
    const tip = $('tip');
    if (!hit || !hit.cell) {
      tip.style.display = 'none';
      return;
    }
    const chunk = state.current;
    const worldX = chunk.x * 16 + hit.x;
    const worldZ = chunk.z * 16 + hit.z;
    const text = Names.label(hit.cell.name, Names.getLocale());
    $('hover').innerHTML = '<b>' + escapeHtml(text) + '</b> ' +
      '<span class="muted">' + escapeHtml(hit.cell.name) + '</span><br>' +
      '<span class="muted">x=' + worldX + ' y=' + hit.cell.y + ' z=' + worldZ + ' · 区块内 ' + hit.x + ',' + hit.z + '</span>';
    tip.textContent = text + ' · y=' + hit.cell.y;
    tip.style.display = 'block';
    tip.style.left = (event.clientX - map.getBoundingClientRect().left) + 'px';
    tip.style.top = (event.clientY - map.getBoundingClientRect().top) + 'px';
  });
  map.addEventListener('pointerleave', function () { $('tip').style.display = 'none'; });

  /* 世界总览：按住拖动翻页，轻点进入单个区块 (World overview: drag to page through, tap to open a single chunk) */
  let dragFrom = null;
  map.addEventListener('pointerdown', function (event) {
    if (state.mode !== 'world') return;
    dragFrom = { x: event.clientX, y: event.clientY, id: event.pointerId };
    try { map.setPointerCapture(event.pointerId); } catch (e) { }
  });
  map.addEventListener('pointerup', function (event) {
    if (state.mode !== 'world' || !dragFrom) return;
    const dx = event.clientX - dragFrom.x;
    const dy = event.clientY - dragFrom.y;
    const id = dragFrom.id;
    dragFrom = null;
    try { map.releasePointerCapture(id); } catch (e) { }
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      const hit = worldCellAt(event);
      if (hit && hit.chunk) {
        state.mode = 'top';
        $('mode').value = 'top';
        syncWorldNav();
        selectChunk(hit.chunk);
      } else if (hit) {
        $('edgeInfo').textContent = '区块 (' + hit.cx + ',' + hit.cz + ') 不存在，这个位置还没被探索过';
      }
      return;
    }
    if (Math.abs(dx) > Math.abs(dy)) moveWorld(dx > 0 ? -1 : 1, 0);
    else moveWorld(0, dy > 0 ? -1 : 1);
  });
  map.addEventListener('pointercancel', function () { dragFrom = null; });

  map.addEventListener('click', function (event) {
    if (state.mode === 'world') return;   /* 世界总览的点击在 pointerup 里处理 (Overview clicks are handled in pointerup) */
    if (state.mode !== 'layer') {
      $('editHint').textContent = '地表俯视只查看。要改方块，先在上面的模式里切到「按 Y 切层」。';
      return;
    }
    const hit = cellAt(event);
    if (!hit) return;
    const chunk = state.current;
    const sub = Math.floor(state.y / 16);
    const decoded = ensureSection(chunk, sub);
    if (!decoded) {
      $('editHint').textContent = 'Y=' + state.y + ' 这一段读不出来，不能改。';
      return;
    }
    const before = Edit.nameAt(decoded, hit.x, state.y & 15, hit.z);
    try {
      const changed = Edit.place(decoded, hit.x, state.y & 15, hit.z, state.picked);
      if (!changed) return;
    } catch (e) {
      $('editHint').textContent = '改不了：' + ((e && e.message) || e);
      return;
    }
    state.history.push({ chunk: chunk, sub: sub, x: hit.x, y: state.y, z: hit.z, before: before, after: state.picked });
    $('editHint').textContent = '把 (' + hit.x + ',' + state.y + ',' + hit.z + ') 从 ' +
      Names.label(before, Names.getLocale()) + ' 换成 ' + Names.label(state.picked, Names.getLocale()) + '。还没保存。';
    render();
    updateEditState();
  });

  /* ---------------- 批量：清空整块 / 清空一层 / 铺满 ---------------- (---------------- batch: clear the chunk / clear one layer / fill ----------------) */
  function batchCells() {
    let n = 0;
    state.batch.forEach(function (b) {
      n += b.kind === 'clearChunk' ? b.segs * 4096 : (b.kind === 'section' ? 4096 : 256);
    });
    return n;
  }

  /* 危险按钮：点一次变成「再点一次确认」，4 秒内不点就自动收回 (Dangerous button: the first click becomes "click again to confirm", reverting after 4 seconds) */
  function armConfirm(btn, run) {
    if (!btn) return;
    if (btn.dataset.armed === '1') {
      btn.dataset.armed = '';
      btn.textContent = btn.dataset.label || btn.textContent;
      run();
      return;
    }
    btn.dataset.label = btn.textContent;
    btn.dataset.armed = '1';
    btn.textContent = '再点一次确认';
    setTimeout(function () {
      btn.dataset.armed = '';
      btn.textContent = btn.dataset.label;
    }, 4000);
  }

  function needChunk() {
    if (!state.current) { $('editHint').textContent = '先在左边选一个区块。'; return false; }
    return true;
  }

  function snapshotSection(rec) {
    return { rec: rec, raw: rec.raw, value: rec.value, dirty: rec.dirty };
  }

  function doClearChunk() {
    if (!needChunk()) return;
    const chunk = state.current;
    const entry = terrainRecords(chunk);
    const parts = [], snapshot = [];
    let segs = 0;
    entry.records.forEach(function (rec, sub) {
      const d = decodedAt(chunk, sub);
      if (!d) return;
      snapshot.push(snapshotSection(rec));
      if (Edit.clearSection(d)) { parts.push(d); segs++; }
    });
    if (!segs) { $('editHint').textContent = '这块里没有能改的子区块，清不了。'; return; }
    state.batch.push({ kind: 'clearChunk', chunk: chunkKey(chunk), parts: parts, snapshot: snapshot, segs: segs });
    $('editHint').textContent = '已把这块 ' + segs + ' 个子区块（' + (segs * 16) + ' 层）全部清成空气。还没保存 —— 确认后点「保存为新存档」。';
    render();
    updateEditState();
  }

  /* 目标段在存档里还不存在时，现场补一个全空气的空段，这样往空处放方块也能成 (When the target section does not exist yet, create an all-air empty section so placing blocks into empty space works too) */
  function ensureSection(chunk, sub) {
    const entry = terrainRecords(chunk);
    let decoded = entry.decoded.get(sub);
    if (decoded) return decoded;
    /* 存档里有这一段但解不开 → 真坏了，不硬造 (The section exists but cannot be decoded -> genuinely broken, do not fabricate) */
    if (entry.records.has(sub)) return decodedAt(chunk, sub);
    entry.failed.delete(sub);
    let version = entry.version || 9;
    if (!entry.version) {
      entry.records.forEach(function (rec) {
        try {
          const d = Edit.decode(rec.value);
          if (d && d.version) version = d.version;
        } catch (e) { /*读不出来就用 9 (cannot read it, fall back to 9) */ }
      });
    }
    decoded = Edit.blankSection(version, sub * 16);
    const rec = { key: terrainKey(chunk, sub), value: null, raw: null, tags: [], dirty: false, terrain: true };
    entry.records.set(sub, rec);
    decoded.record = rec;
    entry.decoded.set(sub, decoded);
    if (state.session.records && state.session.records.indexOf(rec) < 0) state.session.records.push(rec);
    return decoded;
  }

  function currentSection() {
    if (!needChunk()) return null;
    const chunk = state.current;
    const sub = Math.floor(state.y / 16);
    const decoded = ensureSection(chunk, sub);
    if (!decoded) { $('editHint').textContent = 'Y=' + state.y + ' 这一段读不出来，不能改。'; return null; }
    return { chunk: chunk, sub: sub, decoded: decoded };
  }

  function doClearLayer() {
    const at1 = currentSection();
    if (!at1) return;
    const rec = at1.decoded.record;
    state.batch.push({
      kind: 'layer', chunk: chunkKey(at1.chunk), parts: [at1.decoded],
      snapshot: [snapshotSection(rec)], segs: 1,
    });
    Edit.fillLayer(at1.decoded, state.y & 15, 'minecraft:air');
    $('editHint').textContent = 'Y=' + state.y + ' 这一层 16×16 已清成空气。还没保存。';
    render();
    updateEditState();
  }

  function doFillLayer() {
    const at1 = currentSection();
    if (!at1) return;
    const rec = at1.decoded.record;
    state.batch.push({
      kind: 'layer', chunk: chunkKey(at1.chunk), parts: [at1.decoded],
      snapshot: [snapshotSection(rec)], segs: 1,
    });
    Edit.fillLayer(at1.decoded, state.y & 15, state.picked);
    $('editHint').textContent = 'Y=' + state.y + ' 这一层铺满了 ' + Names.label(state.picked, Names.getLocale()) + '。还没保存。';
    render();
    updateEditState();
  }

  function doFillSection() {
    const at1 = currentSection();
    if (!at1) return;
    const rec = at1.decoded.record;
    state.batch.push({
      kind: 'section', chunk: chunkKey(at1.chunk), parts: [at1.decoded],
      snapshot: [snapshotSection(rec)], segs: 1,
    });
    Edit.fillSection(at1.decoded, state.picked);
    $('editHint').textContent = 'Y=' + state.y + ' 所在的整段 16×16×16 填满了 ' + Names.label(state.picked, Names.getLocale()) + '。还没保存。';
    render();
    updateEditState();
  }

  function doUndoBatch() {
    const b = state.batch.pop();
    if (!b) return;
    b.snapshot.forEach(function (snap) {
      snap.rec.raw = snap.raw;
      snap.rec.value = snap.value;
      snap.rec.dirty = snap.dirty;
    });
    /* 解码缓存作废，下次重读原始字节 (Decode cache invalidated; the raw bytes are read again next time) */
    if (state.session && state.session.sections) {
      const parts = b.chunk.split(':');
      const key = b.chunk;
      state.cache.delete(key);
    }
    $('editHint').textContent = '已撤回上一次批量改动。';
    render();
    updateEditState();
  }

  /* ---------------- 撤销 / 保存 ---------------- (---------------- undo / save ----------------) */
  function updateEditState() {
    const total = state.history.length + batchCells();
    $('editCount').textContent = '改动 ' + total + ' 格';
    $('undo').disabled = !state.history.length;
    $('save').disabled = total === 0;
    const ub = $('undoBatch');
    if (ub) ub.disabled = !state.batch.length;
  }

  $('clearChunk').addEventListener('click', function () {
    armConfirm(this, doClearChunk);
  });
  $('clearLayer').addEventListener('click', function () { doClearLayer(); });
  $('fillLayer').addEventListener('click', function () { doFillLayer(); });
  $('fillSection').addEventListener('click', function () { doFillSection(); });
  $('undoBatch').addEventListener('click', function () { doUndoBatch(); });

  $('undo').addEventListener('click', function () {
    const last = state.history.pop();
    if (!last) return;
    const decoded = decodedAt(last.chunk, last.sub);
    if (decoded) Edit.place(decoded, last.x, last.y & 15, last.z, last.before);
    $('editHint').textContent = '已撤销一格。';
    render();
    updateEditState();
  });

  $('save').addEventListener('click', async function () {
    if (!state.history.length && !state.batch.length) return;
    const out = $('saveState');
    out.hidden = false;
    out.className = 'save-state';
    out.textContent = '正在写回…';
    $('save').disabled = true;
    try {
      const touched = new Set();
      state.history.forEach(function (edit) { touched.add(terrainRecords(edit.chunk).decoded.get(edit.sub)); });
      state.batch.forEach(function (b) { b.parts.forEach(function (d) { touched.add(d); }); });
      touched.forEach(function (decoded) {
        if (!decoded || !decoded.record) return;
        decoded.record.raw = Edit.encode(decoded);
        decoded.record.dirty = true;
        /* Java 存档要按 region/区块/段重新拼回去，先把它记下来 (Java saves must be reassembled per region/chunk/section, so record it now) */
        if (state.session && state.session.markEdited) state.session.markEdited(decoded.record);
      });
      for (let i = 0; i < state.history.length; i++) {
        const edit = state.history[i];
        const decoded = terrainRecords(edit.chunk).decoded.get(edit.sub);
        if (!decoded) continue;
        if (!Edit.verify(decoded.record.raw, edit.x, edit.y & 15, edit.z, edit.after)) {
          throw new Error('回读核对失败：第 ' + (i + 1) + ' 处改动没写进去，已中止');
        }
      }
      /* 批量改动抽检：清空后这一段应该是 0 个方块，铺满后应该满 4096 (Spot-check batch edits: after clearing a section should hold 0 blocks, after filling should hold 4096) */
      for (let i = 0; i < state.batch.length; i++) {
        const b = state.batch[i];
        for (let k = 0; k < b.parts.length; k++) {
          const d = b.parts[k];
          if (!d || !d.record) continue;
          const fresh = Edit.decode(d.record.raw);
          const solid = Edit.countSection(fresh);
          if (b.kind === 'clearChunk' && solid !== 0) {
            throw new Error('回读核对失败：清空后第 ' + (i + 1) + ' 段还剩 ' + solid + ' 个方块，已中止');
          }
          if (b.kind !== 'clearChunk' && solid === 0) {
            throw new Error('回读核对失败：填充后第 ' + (i + 1) + ' 段是空的，已中止');
          }
        }
      }
      const built = await state.session.build();
      const blob = new Blob([built.bytes], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = built.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      touched.forEach(function (decoded) { if (decoded && decoded.record) decoded.record.dirty = false; });
      state.history.length = 0;
      state.batch.length = 0;
      updateEditState();
      out.className = 'save-state ok';
      out.textContent = '已生成 ' + built.name + '（' + Math.round(built.bytes.length / 1024) + ' KB）。原档没动，替换前先在游戏里试一下。';
    } catch (e) {
      out.className = 'save-state err';
      out.textContent = '保存失败：' + ((e && e.message) || e);
    } finally {
      $('save').disabled = false;
    }
  });

  /* ---------------- 世界信息（种子） ---------------- (---------------- world info (seed) ----------------) */
  function showWorldInfo() {
    const box = $('worldInfo');
    if (!box) return;
    box.hidden = false;
    let seed = null;
    try { seed = window.MCBE.Voxel.readSeed(state.session.files); } catch (e) { seed = null; }
    /* Java 存档的 level.dat 是大端 NBT，基岩那套读不出来，直接用 session 里解析好的 (A Java save's level.dat is big-endian NBT that the Bedrock reader cannot parse, so use what the session already parsed) */
    if (!seed && state.session && state.session.seed) seed = { text: String(state.session.seed) };
    $('seedVal').textContent = seed ? seed.text : '存档里没写种子';
    let b = null;
    try { b = window.MCBE.Voxel.bounds(state.chunks, 0); } catch (e) { b = null; }
    $('worldExtent').textContent = b
      ? (b.count + ' 个区块 · X ' + b.minX + '~' + b.maxX + ' · Z ' + b.minZ + '~' + b.maxZ)
      : '—';
  }

  const seedCopy = $('copySeed');
  if (seedCopy) seedCopy.addEventListener('click', function () {
    const text = $('seedVal').textContent || '';
    if (!text || text.indexOf('没写') >= 0) return;
    try {
      navigator.clipboard.writeText(text);
      seedCopy.textContent = '已复制';
      setTimeout(function () { seedCopy.textContent = '复制'; }, 1200);
    } catch (e) { /*不支持剪贴板就手动选 (without clipboard support, select manually) */ }
  });

  /* ---------------- 3D 预览 ---------------- (---------------- 3D preview ----------------) */
  const V3 = { preview: null, volume: null, cx: null, cz: null, builtSize: 0, size: 4, raf: false, packs: [], atlas: null, cacheTried: false };

  /* 灵迹 LumenTrail：自己的光影参数。改这里就等于换一套光照。 (LumenTrail: its own lighting parameters. Changing these swaps the whole lighting setup.) */
  const FX = {
    vv: { label: '灵动视效（近似）', on: true, sunPower: 0.90, ambient: 0.74, shadowSoft: 0.0013, fog: 0.00020, waterRefl: 0.45, exposure: 1.02, shadowMin: 0.45 },
    rt: { label: '光线追踪（近似）', on: true, sunPower: 1.15, ambient: 0.60, shadowSoft: 0.0007, fog: 0.00010, waterRefl: 0.95, exposure: 1.04, shadowMin: 0.26 },
    off: { label: '原版（关）', on: false },
  };
  const V3FX = { preset: 'vv', time: 9.5, name: '', custom: null };

  /* 图形设置：跟游戏里那两个区块对齐——灵动视效和光线追踪各有各的项。 (Graphics settings: aligned with the two in-game chunk settings -- Vibrant Visuals and ray tracing each have their own entries.)
   * 选项名、档位取值都照游戏里的来（低/中/高/超级、TAAU/双线性、DLSS 质量/平衡/性能、光追渲染距离 8-24）。（* Option names and tiers follow the game (low/medium/high/ultra, TAAU/bilinear, DLSS quality/balanced/performance, ray-traced render distance 8-24).） */
  const FX_OPTS = {
    vv: [
      { k: 'res', label: '分辨率', type: 'range', min: 34, max: 100, step: 1, unit: '%', def: 100 },
      { k: 'up', label: '放大方式', type: 'select', values: [['taau', 'TAAU'], ['bilinear', '双线性']], def: 'taau' },
      { k: 'shadowQ', label: '阴影质量', type: 'select', values: [[0, '低'], [1, '中'], [2, '高'], [3, '超级']], def: 1 },
      { k: 'pshadowQ', label: '点光源阴影质量', type: 'select', values: [[0, '关'], [1, '低'], [2, '中'], [3, '高'], [4, '超级']], def: 0 },
      { k: 'plq', label: '点光源质量', type: 'select', values: [[0, '关'], [1, '低'], [2, '中'], [3, '高'], [4, '超级']], def: 2 },
      { k: 'reflQ', label: '反射质量', type: 'select', values: [[0, '关'], [1, '低'], [2, '中'], [3, '高'], [4, '超级']], def: 2 },
      { k: 'fogQ', label: '体积雾质量', type: 'select', values: [[0, '关'], [1, '低'], [2, '中'], [3, '高'], [4, '超级']], def: 2 },
      { k: 'cloudQ', label: '云', type: 'select', values: [[0, '关'], [1, '低'], [2, '中'], [3, '高'], [4, '超级']], def: 2 },
      { k: 'bloom', label: '泛光', type: 'range', min: 0, max: 100, step: 5, unit: '%', def: 40 },
    ],
    rt: [
      { k: 'rtOn', label: '光线追踪', type: 'select', values: [[1, '开'], [0, '关']], def: 1 },
      { k: 'up', label: '放大（DLSS）', type: 'select', values: [['q', '质量'], ['b', '平衡'], ['p', '性能'], ['off', '关']], def: 'off' },
      { k: 'rtDist', label: '光追渲染距离', type: 'range', min: 8, max: 24, step: 1, unit: ' 区块', def: 12 },
      { k: 'msaa', label: '抗锯齿', type: 'select', values: [[2, '2x MSAA'], [4, '4x MSAA'], [8, '8x MSAA']], def: 4 },
      { k: 'reflQ', label: '反射质量', type: 'select', values: [[2, '中'], [3, '高'], [4, '超级']], def: 4 },
      { k: 'fogQ', label: '体积雾质量', type: 'select', values: [[1, '低'], [2, '中'], [3, '高'], [4, '超级']], def: 2 },
      { k: 'bloom', label: '泛光', type: 'range', min: 0, max: 100, step: 5, unit: '%', def: 35 },
    ],
    off: [],
  };
  const FXV = { vv: {}, rt: {}, off: {} };
  Object.keys(FX_OPTS).forEach(function (m) {
    FX_OPTS[m].forEach(function (o) { FXV[m][o.k] = o.def; });
  });
  /* 光追档的“放大”直接决定分辨率：质量 77%、平衡 67%、性能 50%、关 100% (The ray-tracing "upscale" tier decides the resolution directly: quality 77%, balanced 67%, performance 50%, off 100%) */
  const RT_SCALE = { q: 0.77, b: 0.67, p: 0.50, off: 1.0 };
  try { window.__mcbe = { state: state, V3: V3 }; } catch (e) { }

  /* ---------------- 材质包本机缓存 ---------------- (---------------- local cache of resource packs ----------------)
   * 原版贴图在游戏自己的安装包里（可能是 .brarchive 封着的），没法也不该由工具分发。（* Vanilla textures live inside the game's own installation package (possibly sealed in .brarchive) and neither can nor should be distributed by this tool.）
   * 所以做法是：用户选一次游戏安装包或材质包，工具把用到的贴图拼成图集后存进本机（* So the approach is: the user picks a game installation package or resource pack once, the tool stitches the used textures into an atlas and stores it locally）
   * IndexedDB；以后打开存档自动带上，不必每次重新选、重新解包。（* in IndexedDB; opening a save afterwards picks it up automatically, with no repeated picking or unpacking.）
   * 只缓存“已经拼好的那一张图集”（几百 KB），不缓存整个资源包。（* Only the already-stitched atlas (a few hundred KB) is cached; the whole resource pack never is.） */
  const GlCache = (function () {
    const DB = 'mctoolbox-gl', STORE = 'atlas', KEY = 'atlas-v3';
    function open() {
      return new Promise(function (res, rej) {
        if (!window.indexedDB) return rej(new Error('这台设备不支持本地缓存'));
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = function () {
          const db = r.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      });
    }
    function tx(mode, fn) {
      return open().then(function (db) {
        return new Promise(function (res, rej) {
          const t = db.transaction(STORE, mode);
          const st = t.objectStore(STORE);
          const req = fn(st);
          t.oncomplete = function () { res(req && req.result); };
          t.onerror = function () { rej(t.error); };
        });
      });
    }
    return {
      save: function (obj) { return tx('readwrite', function (st) { return st.put(obj, KEY); }); },
      load: function () { return tx('readonly', function (st) { return st.get(KEY); }); },
      clear: function () { return tx('readwrite', function (st) { return st.delete(KEY); }); },
    };
  })();

  async function saveAtlasCache(atlas, packNames) {
    try {
      const blob = await new Promise(function (res) { atlas.canvas.toBlob(res, 'image/png'); });
      if (!blob) return;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await GlCache.save({
        w: atlas.canvas.width,
        h: atlas.canvas.height,
        cell: atlas.cell,
        grid: atlas.grid,
        bytes: bytes,
        tiles: Array.from(atlas.tiles.entries()),
        packs: packNames,
        ts: Date.now(),
      });
    } catch (e) { /*缓存失败不影响显示 (a cache failure does not affect display) */ }
  }

  async function restoreAtlasCache() {
    if (V3.cacheTried) return;
    V3.cacheTried = true;
    try {
      const rec = await GlCache.load();
      if (!rec || !rec.bytes || !V3.preview) return;
      const blob = new Blob([rec.bytes], { type: 'image/png' });
      const bmp = await createImageBitmap(blob);
      const c = document.createElement('canvas');
      c.width = rec.w; c.height = rec.h;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.drawImage(bmp, 0, 0);
      if (bmp.close) bmp.close();
      const tiles = new Map(rec.tiles || []);
      if (!tiles.size) return;
      V3.preview.setAtlas(c, tiles);
      V3.atlas = { canvas: c, cell: rec.cell, grid: rec.grid, tiles: tiles, missing: [], origin: new Map(), stats: {} };
      V3.packs = (rec.packs || []).map(function (n) { return { name: n, cached: true, placeholder: true }; });
      refreshGl();
      const names = (V3.volume && V3.volume.names) ? V3.volume.names.filter(function (n, i) { return i > 0 && n; }).length : 0;
      if ($('glPackLabel')) {
        $('glPackLabel').textContent = '材质包：' + (rec.packs || ['上次的']).slice(-1)[0] +
          '（本机缓存）· 命中 ' + tiles.size + '/' + (names || tiles.size) + ' 种';
      }
    } catch (e) { console.warn('恢复材质包缓存失败：', e); }
  }

  function engineParams() {
    const base = V3FX.custom && V3FX.custom.on !== false
      ? Object.assign({}, V3FX.custom)
      : Object.assign({}, FX[V3FX.preset] || FX.vv);
    base.on = !!(V3FX.custom && V3FX.custom.on !== false ? true : (FX[V3FX.preset] && FX[V3FX.preset].on));
    if (V3FX.preset === 'off' && !V3FX.custom) base.on = false;
    const v = FXV[V3FX.preset] || {};
    if (!V3FX.custom) {
      if (V3FX.preset === 'rt') {
        base.res = RT_SCALE[v.up] || 1.0;
        base.rtDist = v.rtDist;
        base.msaa = v.msaa;
        base.on = v.rtOn === 0 ? false : true;
      } else if (V3FX.preset === 'vv') {
        base.res = (v.res || 100) / 100;
        if (v.up === 'bilinear') base.res *= 0.96;
      }
      if (v.shadowQ != null) base.shadowQ = v.shadowQ;
      if (v.reflQ != null) base.reflQ = v.reflQ;
      if (v.fogQ != null) base.fogQ = v.fogQ;
      if (v.cloudQ != null) base.cloudQ = v.cloudQ;
      if (v.bloom != null) base.bloom = v.bloom;
      if (v.plq != null) base.plq = v.plq;
      if (v.pshadowQ != null) base.pshadowQ = v.pshadowQ;
    }
    base.time = V3FX.time;
    base.preset = V3FX.preset;
    return base;
  }

  function fxMode() {
    if (V3FX.custom) return 'vv';
    return V3FX.preset === 'off' ? 'off' : V3FX.preset;
  }

  function buildFxPanel() {
    const rows = $('fxRows'), panel = $('fxPanel'), title = $('fxPanelTitle'), note = $('fxNote');
    if (!rows || !panel) return;
    const mode = fxMode();
    const list = FX_OPTS[mode] || [];
    if (!list.length) { panel.hidden = true; return; }
    title.textContent = mode === 'rt' ? '光线追踪设置' : '灵动视效设置';
    rows.innerHTML = '';
    list.forEach(function (o) {
      const row = document.createElement('label');
      row.className = 'fx-row';
      const name = document.createElement('span');
      name.className = 'fx-row-name';
      name.textContent = o.label;
      row.appendChild(name);
      const numeric = typeof o.def === 'number';
      if (o.type === 'select') {
        const sel = document.createElement('select');
        o.values.forEach(function (pair) {
          const op = document.createElement('option');
          op.value = String(pair[0]);
          op.textContent = pair[1];
          sel.appendChild(op);
        });
        sel.value = String(FXV[mode][o.k]);
        sel.addEventListener('change', function () {
          FXV[mode][o.k] = numeric ? +sel.value : sel.value;
          applyEngine();
        });
        row.appendChild(sel);
      } else {
        const wrap = document.createElement('span');
        wrap.className = 'fx-range';
        const inp = document.createElement('input');
        inp.type = 'range';
        inp.min = o.min; inp.max = o.max; inp.step = o.step;
        inp.value = FXV[mode][o.k];
        const out = document.createElement('output');
        out.textContent = inp.value + (o.unit || '');
        inp.addEventListener('input', function () {
          FXV[mode][o.k] = +inp.value;
          out.textContent = inp.value + (o.unit || '');
          applyEngine();
        });
        wrap.appendChild(inp);
        wrap.appendChild(out);
        row.appendChild(wrap);
      }
      rows.appendChild(row);
    });
    note.textContent = mode === 'rt'
      ? '光追这条管线里全局光照、反射、阴影是自带的，没有单独开关；渲染距离和放大最影响观感。抗锯齿要重开一次预览才生效。'
      : '点光源指火把、灯笼那种光。预览里只能做发光加成，没有真正的点光源阴影。';
  }

  function bindFxPanel() {
    const btn = $('glOptBtn');
    if (!btn || btn.__fxBound) return;
    btn.__fxBound = true;
    btn.addEventListener('click', function () {
      const panel = $('fxPanel');
      if (!panel) return;
      const show = panel.hidden;
      panel.hidden = !show;
      btn.setAttribute('aria-expanded', show ? 'true' : 'false');
      if (show) buildFxPanel();
    });
  }

  function applyEngine() {
    if (!V3.preview) return;
    V3.preview.state.engine = engineParams();
    /* 换了预设/设置，画质基准重新来过（先把用户选的分辨率当成上限） (Preset or settings changed, so the quality baseline restarts (the user's resolution becomes the upper bound first)) */
    GLPERF.resUser = null; GLPERF.resAuto = null; GLPERF.res = null;
    if (V3.preview.state.perf) V3.preview.state.perf.reflEvery = 1;
    const pnl = $('fxPanel');
    if (pnl && !pnl.hidden) buildFxPanel();
    requestGlDraw();
    if (window.MCBE && window.MCBE.startGlLoop) window.MCBE.startGlLoop();
    fxLabel();
  }

  /* ---------- 时刻流逝 ---------- */
  const GFLOW = { on: false, spd: 1, last: 0, timer: 0 };
  const GFLOW_SPDS = [1, 4, 16];

  /* 走时钟用定时器而不是只靠 rAF：没有画面伤害时浏览器可能压根不产帧，rAF 就停在那儿
     (Drive the clock with a timer, not just rAF: with nothing else drawing, the browser may not produce frames at all and rAF stalls)
     1 秒 20 刻 = 每小时 50 秒，一天 20 分钟，到 24 点回到 0 */
  function flowTick() {
    if (!GFLOW.on) return;
    const now = (window.performance || Date).now();
    const dt = GFLOW.last ? Math.min(0.5, (now - GFLOW.last) / 1000) : 0;
    GFLOW.last = now;
    if (dt <= 0) return;
    V3FX.time = (V3FX.time + dt * 0.02 * GFLOW.spd) % 24;
    /* 引擎可能还没建好（刚切 3D、网格还在建），有了就同步；没有也不影响钟点本身 (The engine may still be building; sync it if present, but the clock advances either way) */
    const p = V3.preview && V3.preview.state.engine;
    if (p) p.time = V3FX.time;
    stampTime();
    requestGlDraw();
  }
  function setFlow(on) {
    GFLOW.on = !!on;
    GFLOW.last = 0;
    if (GFLOW.on) {
      if (!GFLOW.timer) GFLOW.timer = setInterval(flowTick, 40);
    } else {
      if (GFLOW.timer) { clearInterval(GFLOW.timer); GFLOW.timer = 0; }
    }
    flowLabel();
    if (GFLOW.on && window.MCBE && window.MCBE.startGlLoop) window.MCBE.startGlLoop();
  }
  function flowLabel() {
    const btn = $('glFlow'), spd = $('glSpd');
    if (btn) {
      btn.textContent = GFLOW.on ? '暂停' : '流逝';
      btn.setAttribute('aria-pressed', GFLOW.on ? 'true' : 'false');
    }
    if (spd) spd.textContent = GFLOW.spd + '×';
  }
  /* 钟点读数：滑杆和数字一起刷 (Clock readout: slider and number refresh together) */
  function stampTime() {
    const t = ((V3FX.time % 24) + 24) % 24;
    let h = Math.floor(t);
    let m = Math.round((t - h) * 60);
    if (m >= 60) { m = 0; h = (h + 1) % 24; }
    const out = $('glTimeOut');
    if (out) out.textContent = (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
    const inp = $('glTime');
    if (inp) inp.value = String(t);
  }

  /* 桌面端 Java 那边算完一帧会回调这里，把「谁算的」刷新一下 (On desktop the Java side calls back here after computing a frame so "who computed it" can be refreshed) */
  if (typeof window !== 'undefined') window.__mcLumenJava = function () { fxLabel(); };

  function fxLabel() {
    const el = $('glFxName');
    if (!el) return;
    const p = engineParams();
    const base = !p.on ? '光影已关闭' : (V3FX.custom ? ('自定义：' + (V3FX.name || '导入的光影')) : (FX[V3FX.preset] || {}).label || '');
    /* 安卓上光照是 classes3.dex 里的 Java 算的，桌面上是 JS 算的，界面直接标出来 (On Android lighting is computed in Java inside classes3.dex, on desktop in JS; the UI states which) */
    let src = '';
    try {
      const L = V3.preview && V3.preview.lightOf ? V3.preview.lightOf(p) : null;
      if (L) src = L.fromJava ? ' · Java 算的' : ' · JS 算的';
    } catch (e) { src = ''; }
    el.textContent = base + src;
  }

  function loadFxJson(text, fname) {
    let j = null;
    try { j = JSON.parse(text); } catch (e) { return '不是合法的 JSON'; }
    const src = j && j.lumen ? j.lumen : (j && j.lighting ? j.lighting : j);
    if (!src || typeof src !== 'object') return '里面没有光影参数';
    const pick = {};
    ['sunPower', 'ambient', 'shadowSoft', 'fog', 'waterRefl', 'exposure', 'shadowMin', 'on'].forEach(function (k) {
      if (typeof src[k] === 'number' || typeof src[k] === 'boolean') pick[k] = src[k];
    });
    if (!Object.keys(pick).length) return '这几种参数一个都没找到（sunPower / ambient / fog / waterRefl / exposure）';
    V3FX.custom = pick;
    V3FX.name = (j && (j.name || j.title)) || fname;
    applyEngine();
    return null;
  }

  function ensureGl() {
    if (V3.preview) return V3.preview;
    V3.preview = window.MCBE.Preview3D.create($('gl'));
    applyRenderTier();
    bindGlControls();
    bindFxPanel();
    bindTierSelect();
    bindNativeBtn();
    bindParityBtn();
    if (!V3.packs || !V3.packs.length) restoreAtlasCache();
    return V3.preview;
  }

  function glChunkRange() {
    const chunk = state.current
      || state.chunks.find(function (c) { return (c.dim | 0) === 0; })
      || state.chunks[0];
    if (!chunk) return null;
    const n = V3.size;
    let b = null;
    try { b = window.MCBE.Voxel.bounds(state.chunks, 0); } catch (e) { b = null; }
    /* 存档是稀疏的：297 个区块铺在 47×21 的范围里，中间一定有洞。 (Saves are sparse: 297 chunks spread over a 47x21 area always leave holes.)
       4×4 框里只要有一块没数据，画面就会凭空多出一条竖着的黑缝 ——
       看着就像「一个区块被切成了两半」，其实那一块根本没读进来。
       所以先挑一个「整块都装满」的窗口：优先 4×4，装不下再退 3×3 / 2×2 / 1×1。 */
    const sections = (state.session && state.session.sections) || null;
    const has = function (x, z) {
      if (!sections) return true;
      const g = sections.get('0:' + x + ':' + z);
      return !!(g && g.parts && g.parts.size);
    };
    const sizes = [n, 3, 2, 1];
    const loX = b ? b.minX : chunk.x, hiX = b ? b.maxX : chunk.x;
    const loZ = b ? b.minZ : chunk.z, hiZ = b ? b.maxZ : chunk.z;
    for (let si = 0; si < sizes.length; si++) {
      const m = sizes[si];
      if (m > n) continue;
      /* 在这个尺寸下把所有「能包住当前区块」的落点都试一遍， (At this size, try every position that can enclose the current chunk,)
         离居中最近的最先试 —— 别因为一个角缺就一路退到单块 */
      const x0 = Math.max(loX, chunk.x - m + 1), x1 = Math.min(hiX - m + 1, chunk.x);
      const z0 = Math.max(loZ, chunk.z - m + 1), z1 = Math.min(hiZ - m + 1, chunk.z);
      const cand = [];
      for (let ox = x0; ox <= x1; ox++) for (let oz = z0; oz <= z1; oz++) {
        const dx = (ox + (m - 1) / 2) - chunk.x, dz = (oz + (m - 1) / 2) - chunk.z;
        cand.push({ ox: ox, oz: oz, d: dx * dx + dz * dz });
      }
      cand.sort(function (a, c) { return a.d - c.d; });
      for (let ci = 0; ci < cand.length; ci++) {
        const ox = cand[ci].ox, oz = cand[ci].oz;
        let full = true;
        for (let gx = 0; gx < m && full; gx++) {
          for (let gz = 0; gz < m; gz++) {
            if (!has(ox + gx, oz + gz)) { full = false; break; }
          }
        }
        if (full) {
          V3.rangeNote = (m < n ? '（周围有区块存档里没有，已缩到 ' + m + '×' + m + ' 免得出现黑缝）' : '');
          return { chunk: chunk, cx: ox, cz: oz, n: m };
        }
      }
    }
    let cx = chunk.x - Math.floor(n / 2);
    let cz = chunk.z - Math.floor(n / 2);
    if (b) {
      cx = Math.min(cx, b.maxX - n + 1);
      cz = Math.min(cz, b.maxZ - n + 1);
      cx = Math.max(cx, b.minX);
      cz = Math.max(cz, b.minZ);
    }
    return { chunk: chunk, cx: cx, cz: cz, n: n };
  }

  function buildGlVolume() {
    const range = glChunkRange();
    if (!range) return null;
    if (V3.volume && V3.cx === range.cx && V3.cz === range.cz && V3.builtSize === range.n) return V3.volume;
    const t0 = performance.now();
    const volume = window.MCBE.Voxel.build(state.session.sections, {
      cx: range.cx, cz: range.cz, nx: range.n, nz: range.n, dim: 0,
      yMin: -64, yMax: 319,
    });
    V3.volume = volume; V3.cx = range.cx; V3.cz = range.cz; V3.builtSize = range.n;
    const ms = Math.round(performance.now() - t0);
    $('volumeInfo').textContent = volume.w + '×' + volume.d + '×' + volume.h + ' · ' +
      (volume.stats.blocks || 0).toLocaleString() + ' 格 · 读 ' + ms + 'ms' + (V3.rangeNote || '');
    return volume;
  }

  /* 找这块体积里第一个/最后一个有方块的高度，用来初始化滑块 (Find the first/last height holding blocks in this volume to initialise the slider) */
  function volumeYRange(volume) {
    const w = volume.w, d = volume.d, h = volume.h, data = volume.data;
    let lo = null, hi = null;
    for (let y = 0; y < h; y++) {
      let any = false;
      const base = y * d * w;
      for (let i = 0; i < d * w; i++) { if (data[base + i]) { any = true; break; } }
      if (any) { if (lo === null) lo = y; hi = y; }
    }
    if (lo === null) return null;
    return { lo: volume.yMin + lo, hi: volume.yMin + hi };
  }

  function initGlRange(volume) {
    const r = volumeYRange(volume);
    const bottom = $('glYBottom'), top = $('glYTop');
    const lo = r ? r.lo : -64, hi = r ? r.hi : 319;
    [bottom, top].forEach(function (el) {
      if (!el) return;
      el.min = String(volume.yMin);
      el.max = String(volume.yMax);
    });
    if (bottom) { bottom.value = String(lo); $('glYBottomOut').textContent = String(lo); }
    if (top) { top.value = String(hi); $('glYTopOut').textContent = String(hi); }
    V3.preview.state.yMin = lo;
    V3.preview.state.yMax = hi;
    focusGl(lo, hi, volume);
  }

  /* 相机对准「真正有方块的那一段高度」，不然会盯着一片空气 (Aim the camera at "the height that actually has blocks", otherwise it stares into air) */
  function focusGl(lo, hi, volume) {
    if (!V3.preview || !volume) return;
    const yLo = Math.min(lo, hi) - volume.yMin;
    const yHi = Math.max(lo, hi) - volume.yMin;
    V3.preview.state.target = [volume.w / 2, (yLo + yHi) / 2, volume.d / 2];
    const span = Math.max(volume.w, volume.d, (yHi - yLo) + 6);
    V3.preview.state.dist = Math.max(26, span * 1.75);
  }

  function refreshGl() {
    let preview;
    try { preview = ensureGl(); } catch (e) {
      console.error('[3D 初始化失败]', (e && e.stack) || e);
      $('glInfo').textContent = '这台设备开不了 WebGL：' + ((e && e.message) || e);
      return;
    }
    const volume = buildGlVolume();
    if (!volume) return;
    if (preview.state.volume !== volume) {
      preview.setVolume(volume);
      initGlRange(volume);
    }
    preview.state.engine = engineParams();
    const bottom = +$('glYBottom').value;
    const top = +$('glYTop').value;
    preview.state.yMin = Math.min(bottom, top);
    preview.state.yMax = Math.max(bottom, top);
    preview.state.brightness = (+$('glBright').value) / 100;
    const lo2 = Math.min(bottom, top), hi2 = Math.max(bottom, top);
    const yLo = lo2 - volume.yMin, yHi = hi2 - volume.yMin;
    preview.state.target = [volume.w / 2, (yLo + yHi) / 2, volume.d / 2];
    preview.rebuild();
    requestGlDraw();
    /* 进了 3D 就先测一段帧率：光影开着会一直转（水面/云要动）， (Measure the frame rate once 3D starts: with lighting on it never stops (water and clouds move),)
       光影关着只画 40 帧把帧率量出来 —— 量完按需降分辨率再停。 */
    if (window.MCBE && window.MCBE.startGlLoop) {
      window.MCBE.startGlLoop(preview.state.engine && preview.state.engine.on ? 0 : 40);
    }
    nativeSyncIfNeeded();
  }

  function bindTierSelect() {
    const sel = $('glTier');
    if (!sel) return;
    sel.value = GLT.mode;
    sel.addEventListener('change', function () {
      GLT.mode = sel.value;
      try { localStorage.setItem(GLT_KEY, GLT.mode); } catch (e) {}
      applyRenderTier();
      if (window.MCBE && window.MCBE.startGlLoop) window.MCBE.startGlLoop(40);
    });
  }

  /* 一行字说清楚「多少种方块用上了真贴图」——不用翻下面的长提示 (One line states "how many block types use real textures" so the long hint below is not needed) */
  function texTxt() {
    const a = V3.atlas;
    if (!a || !a.tiles || !a.tiles.size) return '';
    const total = a.tiles.size;
    const blankN = a.blank ? a.blank.length : 0;
    const real = Math.max(0, total - blankN);
    return ' · 贴图 ' + real + '/' + total;
  }

  function requestGlDraw() {
    if (V3.raf) return;
    V3.raf = true;
    requestAnimationFrame(function () {
      V3.raf = false;
      if (state.mode !== '3d' || !V3.preview) return;
      if (GLN.on) return;      /* 原生在画，网页这份先停手 (Native is drawing, so the web copy stands down) */
      try { V3.preview.draw(); } catch (e) { console.error('3D 绘制失败：', e); }
      glPerfFrame();
      const info = V3.preview.info();
      const resTxt = GLPERF.res && GLPERF.res < 0.985 ? ' · 画质 ' + Math.round(GLPERF.res * 100) + '%' : '';
      $('glInfo').textContent = info.faces.toLocaleString() + ' 个面 · ' + info.ms + 'ms · ' +
        (GLPERF.shown ? GLPERF.shown + ' 帧' : '— 帧') + resTxt +
        texTxt() + ' · ' + $('glYBottomOut').textContent + '~' + $('glYTopOut').textContent;
    });
  }


  /* ---------------- 原生渲染（安卓端 EGL + GLES3，走 classes2.dex 里的 GlNative） ---------------- (---------------- native rendering (EGL + GLES3 on Android, GlNative inside classes2.dex) ----------------)
   * WebGL 是一条「网页 → 浏览器 → 显卡驱动」的路，中间那层翻译本身要花钱。（* WebGL is a "page -> browser -> graphics driver" road and that middle translation layer costs time.）
   * 这里直接把顶点、图集、相机丢给手机自己的 EGL 上下文，自己开渲染线程画，（* Here the vertices, atlas and camera go straight into the phone's own EGL context, which renders on its own thread,）
   * 网页只做一件小事：把数据递过去。坏处是画面盖在网页上面，（* and the page does one small thing: hand the data over. The downside is that the image covers the page,）
   * 所以进原生模式时把网页里的 canvas 和 HUD 藏起来，由原生那边自己画一行状态字。（* so entering native mode hides the page's canvas and HUD and native draws its own status line.） */
  const GLN = { on: false, available: false, pushedSig: '', busy: false, err: '' };
  window.__gln = GLN;

  /* 原生桥：安卓上按「开发者选项 → 3D 后端」选 GLES 还是 Vulkan， (Native bridge: on Android the developer options' 3D backend chooses GLES or Vulkan,)
     桌面/网页没有原生桥就回 null，走原来的 WebGL */
  function nativeBridge() {
    if (typeof window !== 'undefined' && window.MCT3D && typeof window.MCT3D.native === 'function') {
      return window.MCT3D.native();
    }
    return (typeof window !== 'undefined' && window.McExt && typeof window.McExt.glVersion === 'function')
      ? window.McExt : null;
  }

  /* 开发者选项里选了「强制 OpenGL ES / 强制 Vulkan」时，进 3D 就自动走原生， (with "force OpenGL ES / force Vulkan" selected there, entering 3D goes native automatically,)
     不用再手点按钮。选了「跟随系统」就什么都不做。 */
  function autoNative() {
    var A = (typeof window !== 'undefined') ? window.MCT3D : null;
    if (!A) return;
    var b = A.get();
    if (b === 'auto' || GLN.on) return;
    if (!V3.preview) return;   /* 网格还没备好，等下一次 render 再说 (The mesh is not ready yet; wait for the next render) */
    var key = b + '|' + (state.glRangeKey || '') + '|' + (V3.preview ? '1' : '0');
    if (GLN.autoSig === key) return;
    GLN.autoSig = key;
    setTimeout(function () {
      if (state.mode !== '3d' || GLN.on) return;
      nativeEnter();
    }, 300);
  }

  function b64FromBytes(u8) {
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < u8.length; i += CH) {
      s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(u8.length, i + CH)));
    }
    return btoa(s);
  }

  /* 分块把内存灌进原生，别一次塞几 MB 的字符串过去（安卓桥会卡死） (Feed memory to native in chunks; never push several MB of string at once (the Android bridge hangs)) */
  function nativeSendBytes(kind, u8) {
    const B = nativeBridge();
    const CH = 192 * 1024;
    for (let off = 0; off < u8.length; off += CH) {
      const part = u8.subarray(off, Math.min(u8.length, off + CH));
      const r = B.glMeshChunk(kind, off, b64FromBytes(part));
      if (String(r).charAt(0) === '!') throw new Error('传 ' + kind + ' 失败：' + r);
    }
  }

  /* 优先把「体素」丢给原生，网格由 dex/jar 里同一个 Mesher 算（1.5 MB 比 8 MB 省） (Prefer handing the voxels to native and let the same Mesher inside the dex/jar build the mesh (1.5 MB instead of 8 MB)) */
  function pushVolumeJava(B) {
    const pv = V3.preview;
    const mi = pv && pv.meshInputs && pv.meshInputs();
    if (!mi || typeof B.glVolume !== 'function') return null;
    const t32 = new Int32Array(mi.tiles.length);
    for (let i = 0; i < mi.tiles.length; i++) t32[i] = mi.tiles[i];
    const r = String(B.glVolume(
      b64FromBytes(mi.data), mi.w, mi.d, mi.h, mi.y0, mi.y1,
      b64FromBytes(new Uint8Array(t32.buffer)), b64FromBytes(mi.flags), mi.bright
    ));
    if (r.charAt(0) === '!') { GLN.javaErr = r; return null; }
    try { return JSON.parse(r); } catch (e) { return {}; }
  }

  function nativePushMesh() {
    const B = nativeBridge();
    const pv = V3.preview;
    if (!B || !pv) return false;
    const m = pv.meshRaw && pv.meshRaw();
    if (!m || !m.count) return false;
    const a = pv.atlasBytes();
    const ab = new Uint8Array(a.data.buffer, a.data.byteOffset, a.data.byteLength);
    if (String(B.glAtlas(b64FromBytes(ab), a.w, a.h)).charAt(0) === '!') throw new Error('传图集失败');

    const jm = pushVolumeJava(B);
    if (jm) {
      GLN.meshVia = 'java';
      GLN.javaMs = jm.ms | 0;
      GLN.javaFaces = jm.faces | 0;
    } else {
      const pos = new Uint8Array(m.pos.buffer, m.pos.byteOffset, m.pos.byteLength);
      const meta = new Uint8Array(m.meta.buffer, m.meta.byteOffset, m.meta.byteLength);
      const cor = m.corner;
      if (String(B.glMeshBegin(pos.length, meta.length, cor.length)).charAt(0) === '!') {
        throw new Error('开网格失败');
      }
      nativeSendBytes('pos', pos);
      nativeSendBytes('meta', meta);
      nativeSendBytes('corner', cor);
      if (String(B.glMeshCommit(m.count)).charAt(0) === '!') throw new Error('提交网格失败');
      GLN.meshVia = 'js';
    }
    nativePushCamera();
    GLN.pushedSig = nativeSig(m);
    return true;
  }

  /* 网格签名：Y 范围 / 面数变了就得重传 (Mesh signature: resend when the Y range or face count changes) */
  function nativeSig(m) {
    return [m.count, state.glRangeKey || '', V3.preview.state.yMin, V3.preview.state.yMax].join(':');
  }

  function nativePushCamera() {
    const B = nativeBridge();
    const st = V3.preview && V3.preview.state;
    if (!B || !st) return;
    B.glCamera(st.yaw, st.pitch, st.dist, st.target[0], st.target[1], st.target[2]);
  }

  function nativeExit(reason) {
    const B = nativeBridge();
    GLN.on = false;
    GLN.err = reason || '';
    try { if (B) B.glDetach(); } catch (e) { }
    const cv = $('gl');
    if (cv) cv.style.visibility = '';
    const wrap = $('glWrap');
    if (wrap) wrap.classList.remove('gl-native');
    const btn = $('glNativeBtn');
    if (btn) { btn.textContent = '原生渲染'; btn.classList.remove('on'); }
    refreshGl();
    if (reason) $('glInfo').textContent = '原生渲染没起来，已回到网页渲染：' + reason;
  }

  function nativeEnter() {
    const B = nativeBridge();
    if (!B) { $('glInfo').textContent = '这一端没有原生渲染（只有安卓版带）'; return; }
    const cv = $('gl');
    const wrap = $('glWrap');
    if (!cv || !wrap) return;
    const r = cv.getBoundingClientRect();
    if (r.width < 40 || r.height < 40) { $('glInfo').textContent = '画面太小，先放大一点再试'; return; }
    /* 上屏前先离屏自检一遍：真机驱动要是不认这套着色器/深度格式， (Self-check offscreen before going on screen: in case the real driver rejects this shader / depth format,)
       就在这一步明确告诉你挂在哪，而不是给你一片黑 */
    const st = nativeSelfTest();
    GLN.selfTest = st;
    if (st && !st.ok) { nativeExit('自检没过（' + selfTestLine(st) + '）'); return; }

    /* CSS 像素 → 物理像素：WebView 里 1 CSS px 就是 devicePixelRatio 个物理像素 (CSS pixels -> physical pixels: 1 CSS px in a WebView is devicePixelRatio physical pixels) */
    const scale = window.devicePixelRatio || 1;
    const res = B.glAttach(Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), scale);
    if (String(res).charAt(0) === '!') { nativeExit('挂不上画面（' + res + '）'); return; }
    GLN.on = true;
    wrap.classList.add('gl-native');
    cv.style.visibility = 'hidden';
    const btn = $('glNativeBtn');
    const isVk = !!(B && B.__backend === 'vulkan');
    const glPath = (!isVk && window.MCT3D && typeof window.MCT3D.glesPath === 'function') ? window.MCT3D.glesPath() : '';
    if (btn) { btn.textContent = '回到网页渲染'; btn.classList.add('on'); }
    try {
      setTimeout(function () {
        if (!GLN.on) return;
        try {
          if (!nativePushMesh()) throw new Error('没有网格（先选一个区块）');
        } catch (e) {
          nativeExit(String((e && e.message) || e));
          return;
        }
        setTimeout(function () {
          let st = '';
          try { st = B.glStatus(); } catch (e) { st = ''; }
          let o = {};
          try { o = JSON.parse(st); } catch (e) { o = {}; }
          if (o && o.err) nativeExit(o.err);
          else if (o && !o.running) nativeExit('渲染线程没起来');
          else if (o && o.fps > 0) $('glInfo').textContent = (isVk ? 'Vulkan 原生渲染中'
              : (glPath === 'so' ? 'GLES 原生渲染中（.so）' : 'GLES 原生渲染中（dex）')) + ' · ' + ((o.verts / 6) | 0) + ' 面 · ' + o.fps + ' 帧'
            + (GLN.meshVia === 'java' ? ' · 网格 Java 算 ' + GLN.javaMs + 'ms' : ' · 网格网页算')
            + (GLN.javaErr ? ' · Java 那路失败：' + GLN.javaErr : '');
        }, 1600);
      }, 260);
    } catch (e) {
      nativeExit(String((e && e.message) || e));
    }
  }


  /* 原生自检：离屏跑一遍，返回 {ok, steps, gl, renderer, mts, depth, vulkan, ms} (Native self-check: run offscreen and return {ok, steps, gl, renderer, mts, depth, vulkan, ms}) */
  function nativeSelfTest() {
    const B = nativeBridge();
    if (!B || typeof B.glSelfTest !== 'function') return null;
    try {
      return JSON.parse(String(B.glSelfTest()));
    } catch (e) { return { ok: false, steps: [], error: String(e) }; }
  }

  /* 把自检结果压成一句人话 (Compress the self-check result into one plain sentence) */
  function selfTestLine(r) {
    if (!r) return '这一端没有原生渲染';
    if (r.ok) {
      return '自检全过 · ' + (r.renderer || '?') + ' · 深度 ' + (r.depth || '?') + ' 位'
        + ' · 纹理 ' + (r.mts || '?') + ' · Vulkan ' + (r.vulkan || '?') + ' · ' + (r.ms || 0) + 'ms';
    }
    const bad = (r.steps || []).find(function (x) { return !x.ok; });
    return '自检没过：' + (bad ? (bad.n + ' — ' + bad.d) : (r.error || '原因不明'));
  }

  /* 真·Vulkan 探测：调 .so 建 instance/device，报设备名和版本 (Real Vulkan probe: call the .so to create an instance/device and report the device name and version) */
  function vkProbeLine() {
    const B = nativeBridge();
    if (!B || typeof B.glVkProbe !== 'function') return '';
    try {
      const j = JSON.parse(String(B.glVkProbe()));
      if (j && j.ok) {
        return ' · Vulkan 设备 ' + j.device + '（' + j.api + '，' + (j.heapMB || 0) + 'MB'
          + (j.deviceCreated ? '，device 已建' : '，device 没建起来') + '）';
      }
      return ' · Vulkan 探测：' + (j.why || j.stage || '失败');
    } catch (e) { return ''; }
  }

  /* 自检结果必须写到自己的框里：以前写进左上角那行 HUD， (The self-check result must go into its own box: it used to be written into the top-left HUD line,)
     可 HUD 每一帧都被重绘覆盖，所以点了跟没点一样，什么都看不见。 */
  function runSelfTestToInfo() {
    const out = $('glTestOut');
    const put = function (t) {
      if (out) { out.textContent = t; out.hidden = false; }
      try { console.log('[自检]', t); } catch (e) {}
    };
    put('正在自检（离屏跑一遍，不动画面）…');
    let done = false;
    const timer = setTimeout(function () {
      if (done) return;
      put('自检没回话：按钮点到了，但 3 秒内原生没返回。\n'
        + '可能是这台机器建不了 EGL 离屏上下文，也可能原生那边卡住了。\n'
        + '点一下「诊断」，把那段文字发我，我照着看。');
    }, 3000);
    setTimeout(function () {
      if (done) return;
      let r = null, vk = '';
      try {
        r = nativeSelfTest();
      } catch (e) {
        done = true; clearTimeout(timer);
        put('自检抛异常：' + (e && (e.stack || e.message) || e));
        return;
      }
      done = true; clearTimeout(timer);
      GLN.selfTest = r;
      try { vk = vkProbeLine(); } catch (e) { vk = ' · Vulkan 探测出错：' + (e && e.message); }
      let txt = selfTestLine(r) + vk;
      if (r && r.steps && r.steps.length) {
        txt += '\n\n';
        txt += r.steps.map(function (x, i) {
          return (i + 1) + '. ' + (x.ok ? '✓ ' : '✗ ') + x.n + (x.d ? ' — ' + x.d : '');
        }).join('\n');
      }
      put(txt);
    }, 30);
  }


  /* ---------------- 开发者选项（devtools.js）要用到的入口 ---------------- (---------------- entry points used by the developer options (devtools.js) ----------------)
   * 只暴露几个动作，别把整个内部状态摊出去；面板本身在 devtools.js 里。（* Expose a few actions only and keep the internal state private; the panel itself lives in devtools.js.） */
  window.__mcdev = {
    selfTest: function () { try { runSelfTestToInfo(); } catch (e) { console.error('[dev] 自检失败', e); } },
    parity: function () { try { runParity(); } catch (e) { console.error('[dev] 对账失败', e); } },
    setRes: function (r) {
      try {
        GLPERF.resUser = r;
        if (V3.preview) V3.preview.setRes(r);
      } catch (e) {}
    },
    info: function () {
      return {
        faces: V3.preview && V3.preview.info ? V3.preview.info().faces : 0,
        perf: window.__glPerf, native: GLN.on, tier: GLT && GLT.mode,
      };
    },
    /* 实验页的开关落到实际行为上；没接线的开关这里就不处理 (Experiment switches are wired to real behaviour; switches without wiring are ignored here) */
    applyFlags: function (f) {
      if (!f) return;
      var V = window.V3, P = V && V.preview;
      if (f['gl.fullRes']) {
        try {
          if (window.GLPERF) { window.GLPERF.resUser = 1; window.GLPERF.resAuto = 1; }
          if (P && P.setRes) P.setRes(1);
        } catch (e) {}
      }
      if (f['gl.noReflect']) {
        try { if (P && P.state && P.state.perf) P.state.perf.reflEvery = 0; } catch (e) {}
      }
      if (f['gl.hud']) {
        try { window.dispatchEvent(new Event('mcd:hud-on')); } catch (e) {}
      }
    },
  };
  try { if (window.MCFLAGS && window.__mcdev.applyFlags) window.__mcdev.applyFlags(window.MCFLAGS); } catch (e) {}

  /* ---------------- 桌面端：拿 jar 里那份 Mesher 复核网页算的网格 ---------------- (---------------- desktop: verify the web-computed mesh against the Mesher in the jar ----------------) */
  function fnvF32(fa) {
    const b = new Uint8Array(fa.buffer, fa.byteOffset, fa.byteLength);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 16777619) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }

  function note(txt) {
    const el = $('glNote');
    if (el) { el.textContent = txt; el.hidden = !txt; }
  }

  async function runParity() {
    const info = null;
    const D = window.McDesktop;
    const pv = V3.preview;
    if (!D || typeof D.lumenMesh !== 'function' || !pv) return;
    const mi = pv.meshInputs && pv.meshInputs();
    const m = pv.meshRaw && pv.meshRaw();
    if (!mi || !m || !m.count) { note('先在 3D 里选个区块再对账'); return; }
    note('正在让 jar 里的 Mesher 算同一份体素…');
    const t32 = new Int32Array(mi.tiles.length);
    for (let i = 0; i < mi.tiles.length; i++) t32[i] = mi.tiles[i];
    const jsFaces = pv.state.faces, jsHash = fnvF32(m.pos), jsMeta = fnvF32(m.meta);
    const t0 = performance.now();
    let out = '';
    try {
      out = await D.lumenMesh({
        w: mi.w, d: mi.d, h: mi.h, y0: mi.y0, y1: mi.y1, bright: mi.bright,
        dataB64: b64FromBytes(mi.data), tilesB64: b64FromBytes(new Uint8Array(t32.buffer)),
        flagsB64: b64FromBytes(mi.flags),
      });
    } catch (e) { out = ''; }
    const ms = Math.round(performance.now() - t0);
    let j = {};
    try { j = JSON.parse(out); } catch (e) { j = {}; }
    if (j.error) { note('对账没跑起来：' + j.error); return; }
    const same = (j.faces | 0) === (jsFaces | 0) && (j.count | 0) === m.count
      && j.posHash === jsHash && j.metaHash === jsMeta;
    GLN.parity = { same: same, js: jsFaces, java: j.faces | 0, ms: ms, jms: j.ms | 0 };
    note((same ? '对上了' : '对不上') + '：网页 ' + jsFaces + ' 面 / Java ' + (j.faces | 0) + ' 面'
      + (same ? '（位置和 meta 哈希都一致 · Java ' + (j.ms | 0) + 'ms，来回 ' + ms + 'ms）'
              : '（哈希 ' + j.posHash + '/' + j.metaHash + ' ≠ ' + jsHash + '/' + jsMeta + '）'));
  }

  function bindParityBtn() {
    const btn = $('glParityBtn');
    if (!btn) return;
    const D = window.McDesktop;
    const can = !!(D && typeof D.lumenMesh === 'function');
    btn.hidden = !(can && window.MCDEV && window.MCDEV.on);
    if (can) btn.addEventListener('click', function () { runParity(); });
  }

  function bindNativeBtn() {
    const btn = $('glNativeBtn');
    if (!btn) return;
    const B = nativeBridge();
    GLN.available = !!B;
    /* 调试入口只在开发版露出：正式版（版本号不带 beta）自动藏起来， (The debug entry only appears in development builds: release builds (no beta in the version) hide it,)
       用不着谁去代码里改布尔值 —— 判定在 devtools.js 里按版本号做 */
    const dev = !!(window.MCDEV && window.MCDEV.on);
    btn.hidden = !(B && dev);
    const tb = $('glTestBtn');
    if (tb) {
      tb.hidden = !(B && dev);
      tb.addEventListener('click', runSelfTestToInfo);
    }
    btn.addEventListener('click', function () {
      if (GLN.on) nativeExit('');
      else nativeEnter();
    });
  }

  /* 原生开着时，Y 范围/区块变了要重传网格 (While native is active, a change of Y range or chunk means resending the mesh) */
  function nativeSyncIfNeeded() {
    if (!GLN.on || GLN.busy) return;
    const pv = V3.preview;
    const m = pv && pv.meshRaw && pv.meshRaw();
    if (!m || !m.count) return;
    nativePushCamera();
    const sig = nativeSig(m);
    if (sig === GLN.pushedSig) return;
    GLN.busy = true;
    try { nativePushMesh(); } catch (e) { nativeExit(String((e && e.message) || e)); }
    GLN.busy = false;
  }

  /* ---------------- 渲染档位 ---------------- (---------------- render tiers ----------------)
   * 先让 gltier.js 探一遍这台机器（显卡名、WebGL 版本、核数、内存），（* First let gltier.js probe this machine (GPU name, WebGL version, core count, memory),）
   * 判成 low / mid / high 之后，把「默认画多细」一次性配上：（* then, once classified low / mid / high, configure "how detailed by default" in one go:）
   * 画布分辨率比例、设备像素比上限、阴影贴图边长、水面倒影隔几帧。（* canvas resolution scale, device pixel ratio cap, shadow map size, water reflection interval in frames.）
   * 用户可以在「画质」下拉里手动钉死某一档，钉死就不再看探测结果。（* Users can pin a tier in the quality dropdown, and a pinned tier ignores the probe results.） */
  const GLT = { mode: 'auto', tier: 'mid', info: null };
  const GLT_KEY = 'mctb.gltier';
  window.__glt = GLT;   /* 自测用 (For self-testing) */

  function loadTierPref() {
    try {
      const v = localStorage.getItem(GLT_KEY);
      if (v === 'low' || v === 'mid' || v === 'high' || v === 'auto') GLT.mode = v;
    } catch (e) {}
  }

  function applyRenderTier() {
    const pv = V3.preview;
    if (!pv || !window.MCBE.GLTier) return;
    if (!GLT.info) GLT.info = window.MCBE.GLTier.probe();
    GLT.tier = GLT.mode === 'auto' ? GLT.info.tier : GLT.mode;
    const t = window.MCBE.GLTier.tierOf(GLT.tier);
    pv.setShadow(t.shadow);
    pv.setPrCap(t.prCap);
    pv.setRes(t.scale);
    const perf = pv.state.perf;
    if (perf) { perf.reflEvery = t.refl; }
    GLPERF.resUser = t.scale;
    GLPERF.resAuto = t.scale;
    GLPERF.res = t.scale;
    const sel = $('glTier');
    if (sel && sel.value !== GLT.mode) sel.value = GLT.mode;
    const gpu = $('glGpu');
    if (gpu) {
      gpu.textContent = window.MCBE.GLTier.oneLine(GLT.info) +
        (GLT.mode === 'auto' ? '｜自动判成「' + t.label + '」' : '｜手动锁定「' + t.label + '」');
      gpu.title = t.desc + '\n判定依据：' + GLT.info.why;
      /* 桌面端顺便把 Electron 自己的硬件加速状态也读出来： (On desktop also read Electron's own hardware acceleration state:)
         有些人桌面版卡，其实就是显卡加速被系统关掉了，这里能直接看出来 */
      const D = window.McDesktop;
      if (D && typeof D.gpuInfo === 'function' && GLN.deskGpu !== undefined) {
        gpu.textContent += GLN.deskGpu ? '｜桌面硬件加速 ' + GLN.deskGpu : '';
      } else if (D && typeof D.gpuInfo === 'function' && GLN.deskGpu === undefined) {
        GLN.deskGpu = '';
        Promise.resolve(D.gpuInfo()).then(function (txt) {
          let o = {}; try { o = JSON.parse(txt); } catch (e) { }
          GLN.deskVk = (o.vulkan === 'enabled') ? '可用（Chromium 已在用）'
            : (o.vulkan === 'disabled_off' ? '被系统/驱动关掉了' : (o.vulkan || '未知'));
          GLN.deskVkLoader = o.vkLoader || '';
          const on = String(o.accel || '').indexOf('enabled') === 0;
          GLN.deskGpu = String(o.accel || '').indexOf('disabled_software') >= 0
            ? '关（走软件，建议在设置里打开）' : (on ? '开' : (o.accel || '未知'));
          /* 这行字只在换画质档时刷新，所以拿回来以后自己往上补一句 (This line is only refreshed when the quality tier changes, so append a sentence to it after reading) */
          appendGpu('桌面硬件加速 ' + GLN.deskGpu);
          askVkProbe();
          refreshGl();
        }, function () { });
      }
    }
    requestGlDraw();
  }

  /* 往画质那行尾巴上补一段（同一段不重复加） (Append a segment to the quality line (never adding the same segment twice)) */
  function appendGpu(txt) {
    const el = $('glGpu');
    if (!el || !txt) return;
    if (el.textContent.indexOf(txt) >= 0) return;
    el.textContent += '｜' + txt;
  }

  /* 桌面端：跑包里自带的小程序问 Vulkan（和安卓 .so 同一份 C） (Desktop: run the small program shipped in the package to ask Vulkan (the same C as the Android .so)) */
  function askVkProbe() {
    const D = window.McDesktop;
    if (!D || typeof D.vkProbe !== 'function' || GLN.vkAsked) return;
    GLN.vkAsked = true;
    Promise.resolve(D.vkProbe()).then(function (txt) {
      let j = {}; try { j = JSON.parse(String(txt)); } catch (e) { }
      if (j && j.ok) {
        appendGpu('Vulkan ' + j.device + '（' + j.api + '，' + (j.heapMB || 0) + 'MB'
          + (j.deviceCreated ? '，device 已建' : '') + '）');
      } else {
        /* 探测没过：说一句短话，别把整段 JSON 塞进 HUD (Probe failed: say it in one short sentence; never dump the whole JSON into the HUD) */
        const why = {
          'no-binary': '没带探测程序', 'loader': '没装 Vulkan 运行库',
          'instance': '驱动不给用', 'devices': '没有可用设备', 'run': '程序没跑起来',
          'spawn': '程序没跑起来', 'timeout': '探测超时',
        }[j.stage] || (j.stage || '未知');
        appendGpu('Vulkan ' + why + (GLN.deskVk ? '（Chromium：' + GLN.deskVk + '）' : ''));
      }
    }, function () { });
  }

  loadTierPref();

  /* ---------------- 帧率监测 + 自动降画质 ---------------- (---------------- frame-rate monitoring + automatic quality reduction ----------------)
   * 目标就一条：低端机（Redmi 9A / Helio G25 那档）也得有 20 帧往上。（* One goal: even low-end phones (Redmi 9A / Helio G25 class) must stay above 20 fps.）
   * 做法是「画小图再拉大」：像素少了它自然就快了，画面内容一点不少。（* The trick is "draw small and stretch": fewer pixels is naturally faster with no loss of content.）
   * 一直稳不住就自动往下调，帧数富余了再慢慢往回加，不用人操心。（* If it never stabilises, step down automatically; with headroom to spare, step back up slowly. No user involvement needed.） */
  /* 帧率怎么算才对（两次踩坑后定稿）： (How to measure the frame rate correctly (settled after two mistakes):)
   * 坑一：拿「帧间隔滑动平均、初值 16ms、只测 40 帧」算，平均没收敛就停表，（* Mistake one: a sliding average of frame intervals with an initial 16ms, measuring only 40 frames, stops before the average converges,）
   *       停在 16.4ms → 报 61 帧。可屏幕 60Hz，rAF 一帧只回调一次，根本到不了 61。（* stopping at 16.4ms -> reporting 61 fps. But a 60Hz screen fires rAF once per frame and can never reach 61.）
   * 坑二：在动画驱动那条 rAF 里量间隔 —— 那条只负责「叫一声来画」，（* Mistake two: measuring intervals in the animation-driving rAF -- that one only asks for a draw,）
   *       它自己的节奏受 vsync 管，跟真正的绘制耗时没关系，量出来还是 60。（* its pace is governed by vsync and unrelated to real draw cost, so it still measures 60.）
   * 现在只在真正画完一帧的地方计数：固定时间窗里数了多少帧 = 实测帧率。（* Now counting happens only where a frame is actually finished: frames counted in a fixed time window = the measured frame rate.）
   * 每个绘制都在 rAF 回调里，所以显示值天然不会超过屏幕刷新率，也不用再猜刷新率。（* Every draw happens in an rAF callback, so the displayed value can never exceed the refresh rate and guessing the refresh rate is unnecessary.） */
  const GLPERF = {
    ema: 0, fps: 0, shown: 0, res: null, resAuto: null, resUser: null,
    n: 0, t0: 0, ms: 0,
  };
  window.__glPerf = GLPERF;

  /* 每真画完一帧调一次 (Called once per genuinely finished frame) */
  function glPerfFrame() {
    const now = (window.performance || Date).now();
    if (!GLPERF.t0) { GLPERF.t0 = now; GLPERF.n = 0; return; }
    GLPERF.n++;
    const span = now - GLPERF.t0;
    if (span < 500) return;                       /* 至少攒半秒再算，别跳数 (Accumulate at least half a second before computing, so the number does not jump) */
    const per = span / GLPERF.n;                  /* 平均帧间隔 (Average frame interval) */
    GLPERF.fps = Math.round(1000 / Math.max(1, per));
    GLPERF.shown = Math.min(240, Math.max(1, GLPERF.fps));
    GLPERF.t0 = now;
    GLPERF.n = 0;
    /* 调档用的平滑值也走真值，第一帧不吃 16ms 的假种子 (The smoothed value used for tier changes also uses real numbers, so the first frame does not eat a fake 16ms seed) */
    GLPERF.ema = GLPERF.ema ? GLPERF.ema * 0.6 + per * 0.4 : per;
    glGovernor();
  }

  function glGovernor() {
    const pv = V3.preview;
    if (!pv) return;
    const p = pv.state.engine;
    const perf = pv.state.perf || {};
    const on = !!(p && p.on);
    /* 没开光影也照样调：之前只有开着光影才管帧率，所以「原版（关）」时帧数再低都没人管 (Also works without lighting: previously the frame rate was only managed with lighting on, so "vanilla (off)" was never helped however low it got) */
    if (GLPERF.resUser == null) {
      GLPERF.resUser = on ? (p.res != null ? p.res : 1) : (perf.res != null ? perf.res : 1);
    }
    if (GLPERF.resAuto == null) GLPERF.resAuto = GLPERF.resUser;
    /* 20 帧是底线（50ms），28 帧算充裕（36ms） (20 fps is the floor (50ms), 28 fps counts as comfortable (36ms)) */
    if (GLPERF.ema > 80) {
      /* 实在扛不住：降到 35%，倒影这帧干脆不画（水面还留天空色反光） (Really struggling: drop to 35% and skip reflections entirely that frame (water keeps a sky-coloured sheen)) */
      GLPERF.resAuto = Math.max(0.35, GLPERF.resAuto * 0.88);
      pv.state.perf.reflEvery = 0;
      /* 分辨率已经压到底还卡，就再砍一刀阴影贴图 —— 只有「自动」档才这么干， (If it still stutters at the lowest resolution, cut the shadow map too -- only in the "auto" tier,)
         手动锁定高画质的人不想被偷偷改 */
      const now = (window.performance || Date).now();
      if (GLT.mode === 'auto' && perf.shadow > 512 && (!GLPERF.shadowAt || now - GLPERF.shadowAt > 4000)) {
        GLPERF.shadowAt = now;
        pv.setShadow(Math.max(512, (perf.shadow / 2) | 0));
      }
    } else if (GLPERF.ema > 62) {
      GLPERF.resAuto = Math.max(0.38, GLPERF.resAuto * 0.90);
      pv.state.perf.reflEvery = 3;
    } else if (GLPERF.ema > 55) {
      GLPERF.resAuto = Math.max(0.40, GLPERF.resAuto * 0.90);
      pv.state.perf.reflEvery = 2;
    } else if (GLPERF.ema > 42) {
      GLPERF.resAuto = Math.max(0.40, GLPERF.resAuto * 0.95);
      pv.state.perf.reflEvery = 2;
    } else if (GLPERF.ema < 26) {
      GLPERF.resAuto = Math.min(GLPERF.resUser, GLPERF.resAuto * 1.04);
      if (GLPERF.ema < 20) pv.state.perf.reflEvery = 1;
    }
    const r = Math.min(GLPERF.resUser, GLPERF.resAuto);
    GLPERF.res = r;
    if (on) {
      if (Math.abs((p.res || 1) - r) > 0.005) { p.res = r; pv.state.engine = p; }
    } else if (Math.abs((perf.res || 1) - r) > 0.005) {
      pv.setRes(r);
    }
  }

  /* 引擎开着时持续刷新：水面波纹、云、太阳位置才会跟着动。 (Keeps refreshing while the engine runs so water ripples, clouds and the sun position all move.)
     跑多久由帧率监测自己决定（见 glGovernor），卡了就降分辨率，不靠人手动关。 */
  let glLoopOn = false;
  let glBurst = 0;          /* 光影关着的时候只画这么多帧：测出帧率就停，别一直烧电 (With lighting off, draw only this many frames: stop once the rate is measured instead of burning battery) */
  function glLoop() {
    if (state.mode !== '3d' || !V3.preview) { glLoopOn = false; return; }
    const p = V3.preview.state.engine;
    const on = !!(p && p.on);
    if (!on && glBurst <= 0) { glLoopOn = false; return; }
    if (typeof document === 'undefined' || !document.hidden) {
      requestGlDraw();
      if (!on) glBurst--;
    }
    requestAnimationFrame(glLoop);
  }
  /* burst：光影关着时只测一段（默认 40 帧 ≈ 0.7 秒），窗口计数至少要 400ms，够了 (burst: with lighting off, measure one segment only (40 frames by default, about 0.7s); the window needs at least 400ms, which is enough) */
  function startGlLoop(burst) {
    if (burst) glBurst = Math.max(glBurst, burst);
    if (glLoopOn) return;
    glLoopOn = true;
    requestAnimationFrame(glLoop);
  }
  window.MCBE = window.MCBE || {};
  window.MCBE.startGlLoop = startGlLoop;

  let glRangeTimer = null;
  function onGlRange() {
    $('glYBottomOut').textContent = $('glYBottom').value;
    $('glYTopOut').textContent = $('glYTop').value;
    if (glRangeTimer) clearTimeout(glRangeTimer);
    glRangeTimer = setTimeout(function () {
      if (!V3.preview || !V3.preview.state.volume) return;
      V3.preview.state.yMin = Math.min(+$('glYBottom').value, +$('glYTop').value);
      V3.preview.state.yMax = Math.max(+$('glYBottom').value, +$('glYTop').value);
      /* 切了高度区间，镜头也要跟着对上，不然只看得到半截 (Changing the height range must move the camera with it, otherwise only half is visible) */
      const vv = V3.preview.state.volume;
      if (vv) {
        V3.preview.state.target = [
          vv.w / 2,
          ((V3.preview.state.yMin - vv.yMin) + (V3.preview.state.yMax - vv.yMin)) / 2,
          vv.d / 2,
        ];
      }
      V3.preview.rebuild();
      requestGlDraw();
    }, 90);
  }

  function bindGlControls() {
    const canvas = $('gl');
    let drag = null;
    const pointers = new Map();
    let pinchStart = 0, pinchDist = 0;

    canvas.addEventListener('pointerdown', function (event) {
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 1) drag = { x: event.clientX, y: event.clientY };
      if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        pinchStart = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        pinchDist = V3.preview ? V3.preview.state.dist : 0;
        drag = null;
      }
    });

    canvas.addEventListener('pointermove', function (event) {
      if (!V3.preview) return;
      if (pointers.has(event.pointerId)) pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        const now = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (pinchStart > 0) {
          V3.preview.state.dist = Math.max(6, Math.min(600, pinchDist * (pinchStart / Math.max(1, now))));
          requestGlDraw();
        }
        return;
      }
      if (!drag) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      drag = { x: event.clientX, y: event.clientY };
      V3.preview.state.yaw -= dx * 0.008;
      V3.preview.state.pitch = Math.max(-1.45, Math.min(1.45, V3.preview.state.pitch + dy * 0.006));
      requestGlDraw();
    });

    function endPointer(event) {
      pointers.delete(event.pointerId);
      if (pointers.size === 0) { drag = null; pinchStart = 0; }
    }
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);

    canvas.addEventListener('wheel', function (event) {
      event.preventDefault();
      if (!V3.preview) return;
      const k = Math.exp(event.deltaY * 0.0014);
      V3.preview.state.dist = Math.max(6, Math.min(600, V3.preview.state.dist * k));
      requestGlDraw();
    }, { passive: false });

    /* ---- 灵迹引擎：光影档位、时刻、导入第三方参数 ---- (---- LumenTrail engine: lighting tiers, time of day, importing third-party parameters ----) */
    const fxSel = $('glFx'), timeIn = $('glTime');
    if (fxSel) {
      fxSel.value = V3FX.preset;
      fxSel.addEventListener('change', function () {
        V3FX.preset = fxSel.value;
        V3FX.custom = null;
        V3FX.name = '';
        applyEngine();
      });
    }
    if (timeIn) {
      timeIn.value = String(V3FX.time);
      stampTime();
      timeIn.addEventListener('input', function () {
        V3FX.time = +timeIn.value;
        stampTime();
        applyEngine();
      });
    }
    /* 时刻流逝：按钮在「流逝 / 暂停」之间切，倍速循环 1× → 4× → 16× (Time flow: the button toggles, the speed button cycles 1x/4x/16x) */
    const flowBtn = $('glFlow'), spdBtn = $('glSpd');
    if (flowBtn) {
      flowBtn.addEventListener('click', function () { setFlow(!GFLOW.on); });
    }
    if (spdBtn) {
      spdBtn.addEventListener('click', function () {
        const i = GFLOW_SPDS.indexOf(GFLOW.spd);
        GFLOW.spd = GFLOW_SPDS[(i + 1) % GFLOW_SPDS.length];
        flowLabel();
      });
    }
    flowLabel();
    /* 导出贴图：把现在正在用的整张图集 + 方块对应关系打成一个几十 KB 的小文件， (Export textures: pack the atlas currently in use plus the block mapping into a small file of a few tens of KB,)
       发给别人（或发回给我们）就能用同一份真实贴图复现画面，不用传整个安装包 */
    const atlasBtn = $('glAtlasBtn');
    if (atlasBtn) {
      atlasBtn.addEventListener('click', function () {
        const a = V3.atlas;
        if (!a || !a.tiles || !a.tiles.size) { atlasBtn.textContent = '还没载入贴图'; setTimeout(function () { atlasBtn.textContent = '导出贴图'; }, 1500); return; }
        const rows = [];
        a.tiles.forEach(function (t, n) { rows.push([n, t.up, t.down, t.side]); });
        const out = {
          v: 1,
          cell: a.cell || 16,
          grid: a.grid || 16,
          packs: (V3.packs || []).map(function (p) { return p.name; }),
          atlas: V3.preview.atlasImage(4),
          tiles: rows,
        };
        const blob = new Blob([JSON.stringify(out)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const el = document.createElement('a');
        el.href = url;
        el.download = '灵迹贴图包-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(el);
        el.click();
        setTimeout(function () { URL.revokeObjectURL(url); el.remove(); }, 1500);
        atlasBtn.textContent = '已导出 ' + Math.round(blob.size / 1024) + ' KB';
        setTimeout(function () { atlasBtn.textContent = '导出贴图'; }, 2500);
      });
    }
    /* 诊断：把"到底读到了什么"原样摊出来，方便截图回报 (Diagnostics: lay out "what was actually read" verbatim, handy for screenshots in bug reports) */
    const diagBtn = $('glDiagBtn'), diagBox = $('glDiagBox');
    if (diagBtn && diagBox) {
      diagBtn.addEventListener('click', function () {
        if (!diagBox.hidden) { diagBox.hidden = true; diagBtn.textContent = '诊断'; return; }
        diagBox.textContent = diagDump();
        diagBox.hidden = false;
        diagBtn.textContent = '收起';
      });
    }

    const fxBtn = $('glFxImport'), fxFile = $('glFxFile');
    if (fxBtn && fxFile) {
      fxBtn.addEventListener('click', function () { fxFile.click(); });
      fxFile.addEventListener('change', function () {
        const f = fxFile.files && fxFile.files[0];
        if (!f) return;
        const rd = new FileReader();
        rd.onload = async function () {
          const buf = rd.result;
          let err = null;
          if (/\.zip$/i.test(f.name)) {
            /* zip 里找 lumen.json / engine.json (Look for lumen.json / engine.json inside the zip) */
            try {
              const raw = await window.MCBE.Zip.unzip(new Uint8Array(buf));
              let hit = null;
              raw.forEach(function (v, n) {
                if (!hit && /(^|\/)(lumen|engine|light)\.json$/i.test(n)) hit = v;
              });
              if (!hit) err = '这个 zip 里没有 lumen.json';
              else err = loadFxJson(new TextDecoder().decode(hit), f.name);
            } catch (e) { err = 'zip 读不开：' + ((e && e.message) || e); }
          } else {
            err = loadFxJson(new TextDecoder().decode(buf), f.name);
          }
          if (err) $('glFxName').textContent = '导入失败：' + err;
        };
        rd.readAsArrayBuffer(f);
        fxFile.value = '';
      });
    }
    fxLabel();

    $('glYBottom').addEventListener('input', onGlRange);
    $('glYTop').addEventListener('input', onGlRange);
    $('glBright').addEventListener('input', function () {
      $('glBrightOut').textContent = $('glBright').value + '%';
      if (V3.preview && V3.preview.state.volume) {
        V3.preview.state.brightness = (+$('glBright').value) / 100;
        V3.preview.rebuild();
        requestGlDraw();
      }
    });
    if ($('glPackBtn')) {
      $('glPackBtn').addEventListener('click', function () { $('glPack').click(); });
      $('glPack').addEventListener('change', async function () {
        const list = Array.from(this.files || []);
        this.value = '';
        /* 可以一次选多个：按选择顺序叠上去，最后选的那个优先级最高 (Multiple files may be picked at once: they stack in selection order and the last one wins) */
        for (const f of list) { await loadPack(f); }
      });
      const clr = $('glPackClear');
      if (clr) clr.addEventListener('click', function () { clearPacks(); });
      const autoBtn = $('glAutoBtn');
      if (autoBtn) {
        if (window.McDesktop && window.McDesktop.scanSources) {
          autoBtn.hidden = false;
          autoBtn.addEventListener('click', function () { autoFindVanilla(); });
        } else if (window.McExt && window.McExt.scanApks) {
          /* 安卓：装的是自己写的原生桥，能扫下载目录、能直接读安装包里的贴图 (Android: the bundled native bridge can scan the download folder and read textures straight from installation packages) */
          autoBtn.hidden = false;
          autoBtn.addEventListener('click', function () { autoFindVanilla(); });
        } else {
          autoBtn.hidden = true;   /* 浏览器没有文件系统权限，不显示 (The browser has no filesystem permission, so this is not shown) */
        }
      }
      const dirBtn = $('glPackDirBtn'), dirInput = $('glPackDir');
      const rb = $('glRemoteBtn');
      if (rb) {
        rb.addEventListener('click', async function () {
          if (!V3.preview) { $('glPackLabel').textContent = '材质包：先进 3D 预览'; return; }
          const label = $('glPackLabel');
          rb.disabled = true;
          label.textContent = '补官方贴图：取清单…';
          try {
            const pack = await tryRemoteFill(function (t) { label.textContent = '补官方贴图：' + t; });
            if (!pack) { label.textContent = '补官方贴图失败（没网或被挡了），本地包怎么解析的可以点「诊断」看'; }
            else {
              label.textContent = '材质包：' + V3.packs.length + ' 个（' + pack.name + ' 垫底）· ' + atlasNote(V3.atlas);
              requestGlDraw();
            }
          } catch (e) {
            label.textContent = '补官方贴图出错：' + ((e && e.message) || e);
          }
          rb.disabled = false;
        });
      }
      if (dirBtn && dirInput) {
        dirBtn.addEventListener('click', function () { dirInput.click(); });
        dirInput.addEventListener('change', function () {
          if (this.files && this.files.length) loadPackFolder(this.files);
          this.value = '';
        });
      }
    }

    $('glReset').addEventListener('click', function () {
      if (!V3.preview || !V3.preview.state.volume) return;
      const v = V3.preview.state.volume;
      V3.preview.setVolume(v);
      initGlRange(v);
      V3.preview.rebuild();
      requestGlDraw();
    });
  }

  /* 载入材质包：从包里读真实的方块贴图，不再按名字猜颜色。 (Load a resource pack: read real block textures from the pack instead of guessing colours from names.)
   * 可以连着载好几个：后载入的优先级更高（材质包 > 附加包 > 基础包）。（* Several can be loaded in a row: later packs win (resource pack > add-on > base pack).） */
  /* ---------------- 手动载入的包：读一次就记住 ---------------- (---------------- manually loaded packs: remembered after one read ----------------)
   * 浏览器 / 手机都没有"缓存目录"，就把解出来的字节存进浏览器自带的小仓库（IndexedDB）。（* Browsers and phones have no "cache directory", so the extracted bytes go into the browser's small store (IndexedDB).）
   * 同一个文件（名字 + 大小 + 修改时间都一样）第二次选，直接用存好的，不再读一遍。（* The same file (same name, size and modification time) picked again uses the stored copy without reading it again.） */
  const PACKDB = (function () {
    let dbp = null;
    function open() {
      if (dbp) return dbp;
      dbp = new Promise(function (res, rej) {
        if (!window.indexedDB) { rej(new Error('no idb')); return; }
        const rq = indexedDB.open('mctex', 1);
        rq.onupgradeneeded = function () { try { rq.result.createObjectStore('packs'); } catch (e) { } };
        rq.onsuccess = function () { res(rq.result); };
        rq.onerror = function () { rej(rq.error || new Error('idb')); };
      });
      return dbp;
    }
    return {
      get: function (k) {
        return open().then(function (db) {
          return new Promise(function (res) {
            const rq = db.transaction('packs', 'readonly').objectStore('packs').get(k);
            rq.onsuccess = function () { res(rq.result || null); };
            rq.onerror = function () { res(null); };
          });
        }).catch(function () { return null; });
      },
      put: function (k, v) {
        return open().then(function (db) {
          return new Promise(function (res) {
            const tx = db.transaction('packs', 'readwrite');
            tx.objectStore('packs').put(v, k);
            tx.oncomplete = function () { res(true); };
            tx.onerror = function () { res(false); };
            tx.onabort = function () { res(false); };
          });
        }).catch(function () { return false; });
      },
    };
  })();

  async function loadPack(file) {
    const label = $('glPackLabel');
    if (!V3.preview || !V3.preview.state.volume) { label.textContent = '材质包：先进 3D 预览再载入'; return; }
    const rp = window.MCBE && window.MCBE.ResPack;
    if (!rp) { label.textContent = '材质包：模块没加载'; return; }
    if (file.size > 600 * 1024 * 1024) {
      /* GB 级的安装包不能整个读进网页内存，但可以让原生侧按"大小一模一样"把它找出来， (A multi-GB installation package cannot be read into page memory, but the native side can be asked to find it by "exactly the same size",)
         再边解边挑，这样选 apk 也能用 */
      const ex0 = window.McExt;
      if (!ex0 || !ex0.findApkBySize) {
        label.textContent = '这个文件 ' + (file.size / 1048576).toFixed(0) + ' MB，太大读不动。换一个只有贴图的 .zip / .mcpack';
        return;
      }
      label.textContent = '这是安装包（' + (file.size / 1048576).toFixed(0) + ' MB），正在让系统把它找出来…';
      let hit = '';
      try { hit = String(ex0.findApkBySize(String(file.size)) || ''); } catch (e) { hit = ''; }
      if (!hit) {
        label.textContent = '系统没找到这个文件（可能在选择器给出的临时位置）。把它留在手机存储里，点「自动找原版」';
        return;
      }
      __pickedApk = { path: hit, name: file.name, size: file.size };
      await androidFindVanilla();
      return;
    }
    label.textContent = '材质包：读取 ' + file.name + ' …';
    try {
      const ck = file.name + '|' + file.size + '|' + (file.lastModified || 0);
      let bytes = null;
      let fromCache = false;
      try {
        const hit = await PACKDB.get(ck);
        if (hit && hit.data) { bytes = new Uint8Array(hit.data); fromCache = true; }
      } catch (e) { }
      if (!bytes) {
        label.textContent = '材质包：第一次读 ' + file.name + '，读完会记住…';
        bytes = new Uint8Array(await file.arrayBuffer());
        /* 太大的先不存，别把浏览器的小仓库撑爆 (too large to store for now so the browser's store does not overflow) */
        if (bytes.length <= 300 * 1024 * 1024) {
          try { await PACKDB.put(ck, { data: bytes.buffer, name: file.name, size: bytes.length, at: Date.now() }); } catch (e) { }
        }
      }
      const pack = await rp.open(bytes, file.name);
      V3.packs.push(pack);                       /* 数组末尾 = 最高优先级 (End of the array = highest priority) */
      await applyPacks();
      const got = V3.atlas ? V3.atlas.tiles.size : 0;
      const total = (V3.volume && V3.volume.names ? V3.volume.names.filter(function (n, i) { return i > 0 && n; }).length : 0);
      const br = pack.archives && pack.archives.archives ? (' · 解开 ' + pack.archives.archives + ' 个封装包') : '';
      label.textContent = '材质包：' + V3.packs.length + ' 个（' + pack.name + (fromCache ? '，用上次读好的' : '') + ' 最高）· ' + atlasNote(V3.atlas) + br;
    } catch (e) {
      label.textContent = '材质包读取失败：' + ((e && e.message) || e);
    }
  }

  /* ---------------- 从文件夹导入 ---------------- (---------------- importing from a folder ----------------)
   * 用途：原版贴图在你装的游戏里，不归工具分发。游戏目录里的 resource_packs 文件夹（* Purpose: vanilla textures live in your installed game and are not distributed by this tool. Select the game directory's resource_packs folder）
   * （安卓：Android/data/com.mojang.minecraftpe/files/games/com.mojang/resource_packs，（* (Android: Android/data/com.mojang.minecraftpe/files/games/com.mojang/resource_packs,）
   *  Windows/Linux：<安装目录>/data/resource_packs）整个选进来，里面的包就都收下。（* Windows/Linux: <install dir>/data/resource_packs) as a whole and every pack inside is taken in.）
   * 切包不靠层级猜：哪个目录里有 textures/terrain_texture.json，那里就是一个包的根。（* Packs are not guessed from nesting: whichever directory holds textures/terrain_texture.json is a pack root.）
   * 优先级：vanilla / 原版 这类基础包自动垫底，你自己装的材质包压在上面。（* Priority: base packs such as vanilla sit at the bottom, and your own resource packs stack on top.） */
  async function loadPackFolder(fileList) {
    const label = $('glPackLabel');
    const rp = window.MCBE && window.MCBE.ResPack;
    if (!rp || !V3.preview) { label.textContent = '材质包：先进 3D 预览再导入'; return; }
    label.textContent = '材质包：读文件夹…';

    /* 1) 先把整批文件的路径理出来 (1) First work out the paths of the whole batch) */
    const all = [];      /* { path, file } */
    for (const f of fileList) {
      const rel = (f.webkitRelativePath || f.name || '').replace(/\\/g, '/').replace(/^\.?\/+/, '');
      all.push({ path: rel, file: f });
    }

    /* 2) 找包根：每个 .../textures/terrain_texture.json 前面那段 (2) Find pack roots: the part before each .../textures/terrain_texture.json) */
    const roots = [];
    for (const it of all) {
      const m = /(^|\/)textures\/terrain_texture\.json$/i.exec(it.path);
      if (!m) continue;
      const root = it.path.slice(0, m.index + 1);   /* 保留结尾斜杠，根包为空串 (Keep the trailing slash; the root pack is the empty string) */
      if (roots.indexOf(root) < 0) roots.push(root);
    }
    if (!roots.length) {
      label.textContent = '材质包：这个文件夹里没找到资源包（没有 textures/terrain_texture.json）';
      return;
    }
    /* 长的排前面：嵌套包优先归属到更深的那个包根 (Longer roots first: nested packs belong to the deeper pack root) */
    roots.sort(function (a, b) { return b.length - a.length; });

    /* 3) 文件归到最深的匹配包根下 (3) Assign files to the deepest matching pack root) */
    const bags = new Map();
    for (const root of roots) bags.set(root, new Map());
    for (const it of all) {
      for (const root of roots) {
        if (it.path.startsWith(root)) {
          bags.get(root).set(it.path.slice(root.length), it.file);
          break;
        }
      }
    }

    /* 4) 逐包解析 (4) Parse pack by pack) */
    const packs = [];
    for (const [root, bag] of bags) {
      if (!bag.size) continue;
      const files = new Map();
      for (const [rel, file] of bag) {
        try { files.set(rel, new Uint8Array(await file.arrayBuffer())); } catch (e) { }
      }
      const name = root.replace(/\/+$/, '').split('/').pop() || '根目录里的包';
      try {
        const pack = await rp.openFromFiles(files, name);
        if (pack) packs.push(pack);
      } catch (e) { /*缺 json 之类，跳过 (missing json and the like: skip) */ }
    }
    if (!packs.length) { label.textContent = '材质包：读到了目录但没能解析出资源包'; return; }

    /* 5) 基础包垫底（数组越靠后优先级越高） (5) Base packs at the bottom (later in the array = higher priority)) */
    packs.sort(function (a, b) {
      const rank = function (p) { return /vanilla|原版|base|default/i.test(p.name) ? 0 : 1; };
      const r = rank(a) - rank(b);
      return r !== 0 ? r : String(a.name).localeCompare(String(b.name));
    });

    for (const p of packs) V3.packs.push(p);
    await applyPacks();
    const got = V3.atlas ? V3.atlas.tiles.size : 0;
    label.textContent = '材质包：' + V3.packs.length + ' 个 · ' + atlasNote(V3.atlas) + ' · 文件夹里收了 ' +
      packs.length + ' 个包（最高 ' + packs[packs.length - 1].name + '）';
  }

  /* ---------------- 一键自动找原版贴图（仅桌面端） ---------------- (---------------- one-click vanilla texture discovery (desktop only) ----------------)
   * 顺序就是用户要的两层：（* The order is the two layers users asked for:）
   *   1) 先扫「下载」目录（和 下载/MC工具箱），找名字里带 Minecraft 的安装包；（* 1) scan the Downloads folder (and Downloads/MC Toolbox) for installation packages with Minecraft in the name;）
   *   2) 没有，就去本机已装的游戏目录里找资源包，复制一份到「下载/MC工具箱」当临时件，（* 2) failing that, look for resource packs in the locally installed game directory and copy one to Downloads/MC Toolbox as a temporary file,）
   *      解析完立刻删掉，硬盘上不留东西。（* deleting it as soon as parsing finishes so nothing is left on disk.）
   * 浏览器里没有文件系统权限，这条路走不通，按钮直接不显示。（* The browser has no filesystem permission, so this path is unavailable and the button is hidden.） */
  async function autoFindVanilla() {
    const label = $('glPackLabel');
    const rp = window.MCBE && window.MCBE.ResPack;
    const desk = window.McDesktop;
    if (!rp || !V3.preview) { label.textContent = '材质包：先进 3D 预览再找'; return; }
    /* 安卓走原生桥：扫下载目录 → 直接从安装包里取贴图，不落地临时文件 (Android uses the native bridge: scan the download folder -> take textures straight from the installation package with no temporary files) */
    if (window.McExt && window.McExt.scanApks) { return androidFindVanilla(); }
    if (!desk || !desk.scanSources) { label.textContent = '材质包：这个端不支持自动查找，请用「载入材质包」'; return; }

    label.textContent = '正在找安装包…';
    let src;
    let whyNot = '';
    try { src = await desk.scanSources(); } catch (e) { label.textContent = '查找失败：' + (e.message || e); return; }

    /* 第一层：下载目录里的安装包 (First layer: installation packages in the download folder) */
    const pkg = (src.downloads || []).filter(function (d) { return /\.(apk|zip|mcpack|mcaddon|brarchive)$/i.test(d.name); });
    const preferred = pkg.filter(function (d) { return d.hint; });
    const pick = preferred[0] || pkg[0];

    if (pick) {
      label.textContent = '正在看 ' + pick.name + ' 有没有存好的贴图…';
      try {
        /* 先看存过没有：文件没变就直接用，不再把整个安装包读进来 (Check the store first: an unchanged file is used directly without reading the whole package again) */
        let hadCache = false;
        try { const st = await desk.texStatus(pick.path); hadCache = !!(st && st.ok); } catch (e) { }
        if (!hadCache) {
          label.textContent = '第一次遇到这个安装包，正在把贴图存下来（只这一回）…';
          const ex2 = await desk.texExtract(pick.path);
          if (!ex2 || !ex2.ok) throw new Error((ex2 && ex2.error) || '存贴图失败');
        }
        const listText = await desk.texList(pick.path);
        if (!listText) throw new Error('缓存清单是空的');
        const files = new Map();
        let n = 0;
        /* 多版本目录合成一份（同一张图只留版本最高的） (Merge multiple version folders into one (keep only the highest version of each texture)) */
        const deskRows = [];
        listText.split('\n').forEach(function (l) {
          if (!l) return;
          const q = l.split('\t');
          if (q[0] && q[1]) deskRows.push({ name: q[0], sha: q[1] });
        });
        const deskMerged = mergePkgRows(deskRows);
        deskMerged.forEach(function (r) {
          const nm = r.name.slice(r.name.indexOf('/') + 1) || r.name;
          const sha = r.sha;
          files.set(nm, {
            lazy: async function () {
              const r2 = await desk.texRead(pick.path, sha);
              n++;
              if (n % 4 === 0) label.textContent = '正在用存好的贴图（已 ' + n + ' 张）…';
              if (!r2 || !r2.ok) return null;
              return Uint8Array.from(atob(r2.b64), function (c) { return c.charCodeAt(0); });
            },
          });
        });
        /* 贴图封在 .brarchive 里的也要展开 (Also expand textures sealed inside .brarchive) */
        const Br = window.MCBE && window.MCBE.BrArchive;
        const archs = Array.from(files.keys()).filter(function (nm) { return /\.brarchive$/i.test(nm); });
        for (const a of archs) {
          try {
            const ent = files.get(a);
            const ab = ent && ent.lazy ? await ent.lazy() : null;
            if (!ab || !Br) continue;
            const res = Br.read(ab);
            let base = a.replace(/^.*__brarchive\//, '').replace(/\.brarchive$/i, '');
            if (/(^|\/)(__root__|root)$/i.test(base)) base = base.replace(/(^|\/)(__root__|root)$/i, '');
            res.entries.forEach(function (content, entry) {
              const full = base ? (base.replace(/\/+$/, '') + '/' + entry) : entry;
              files.set(full.replace(/^\/+/, ''), content);
            });
          } catch (e) { }
        }
        const pack = await rp.openFromFiles(files, pick.name);
        V3.packs.push(pack);
        await applyPacks();
        const got = V3.atlas ? V3.atlas.tiles.size : 0;
        label.textContent = '材质包：' + pick.name +
          (hadCache ? '（用存好的贴图，没再解包）' : '（贴图已存好，下次直接用）') + ' · ' + atlasNote(V3.atlas);
        return;
      } catch (e) {
        /* 这个包不行，继续往下试游戏目录；把真实原因留住，别让它被"没找到"盖掉 (This package does not work, keep trying the game directory; keep the real reason so "not found" does not mask it) */
        whyNot = (e && e.message) || String(e);
        console.warn('下载目录里的包读不了：', e);
      }
    }

    /* 第二层：本机游戏目录 (Second layer: the local game directory) */
    const roots = src.game || [];
    if (!roots.length) {
      label.textContent = whyNot
        ? ('找到安装包了，但读不出来：' + whyNot)
        : '没找到：下载目录里没有 Minecraft 安装包，也没探测到已安装的游戏';
      return;
    }
    label.textContent = '下载目录没有，正在从游戏目录取（用完会删临时件）…';
    for (const g of roots) {
      let staged = null;
      try {
        const r = await desk.stagePack(g.root);
        if (!r || !r.ok) continue;
        staged = r;
        const list = await desk.listPack(staged.root);
        const files = new Map();
        for (const f of list.files) {
          files.set(f.rel, {
            lazy: async function () {
              const rr = await desk.readFile(staged.root + '/' + f.rel);
              if (!rr || !rr.ok) return null;
              return Uint8Array.from(atob(rr.b64), function (c) { return c.charCodeAt(0); });
            },
          });
        }
        const pack = await rp.openFromFiles(files, '本机游戏（' + g.root.split(/[\\/]/).filter(Boolean).pop() + '）');
        V3.packs.push(pack);
        await applyPacks();
        const got = V3.atlas ? V3.atlas.tiles.size : 0;
        label.textContent = '材质包：本机游戏资源包（临时件已删）· ' + atlasNote(V3.atlas);
        return;
      } catch (e) {
        console.warn('游戏目录取包失败：', e);
      } finally {
        /* 临时件用完就删，不留垃圾 (Temporary files are deleted once used, leaving no rubbish) */
        if (staged && staged.temp) { try { await desk.dropTemp(staged.root); } catch (e) { } }
      }
    }
    label.textContent = '找到游戏目录了，但里面的资源包没能解析出来';
  }

  /* ---------------- 安卓：原生桥版自动找原版 ---------------- (---------------- Android: vanilla discovery through the native bridge ----------------)
   * 和桌面端的两层思路一致，但安卓没法读别的 App 的安装目录，（* Same two-layer idea as desktop, but Android cannot read other apps' install directories,）
   * 所以只扫「下载」里用户自己下过的 Minecraft 安装包（.apk/.zip/.mcpack），（* so only Minecraft installation packages the user downloaded to Downloads are scanned (.apk/.zip/.mcpack),）
   * 找到后直接从 zip 里按需取贴图，不复制、不落地任何临时文件。（* and textures are taken from the zip on demand without copying or creating any temporary file.） */
  /* ---------------- 安卓：原生桥版自动找原版（全异步） ---------------- (---------------- Android: vanilla discovery through the native bridge (fully asynchronous) ----------------)
   * 手机上的调用一律走后台线程 + 回调，网页不会卡住；（* On a phone every call runs on a background thread with callbacks so the page never blocks;）
   * 每一步都在 HUD 上写清楚在干什么，做完/失败都有结果。（* each step writes on the HUD what it is doing, and both success and failure produce a result.） */
  let __mcCbMap = null;
  let __mcSeq = 0;
  let __mcBusy = false;

  window.__mcCall = function (m, a, t) { return mcCall(m, a, t); };

  function mcInit() {
    if (__mcCbMap) return;
    __mcCbMap = new Map();
    window.__mcExtCb = function (id, payload) {
      const h = __mcCbMap.get(id);
      if (!h) return;
      __mcCbMap.delete(id);
      h(payload);
    };
  }

  function mcCall(method, args, timeout) {
    mcInit();
    return new Promise(function (resolve, reject) {
      const id = 'r' + (++__mcSeq);
      let done = false;
      let timer = null;
      let iv = null;
      const finish = function (v) {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        if (iv) clearInterval(iv);
        __mcCbMap.delete(id);
        resolve(v);
      };
      timer = setTimeout(function () {
        if (done) return;
        done = true;
        if (iv) clearInterval(iv);
        __mcCbMap.delete(id);
        reject(new Error('超时'));
      }, timeout || 60000);
      __mcCbMap.set(id, finish);
      /* 两条路取结果：一条是原生回调，一条是主动来问（更可靠） (Two ways to get the result: a native callback, or actively asking (more reliable)) */
      iv = setInterval(function () {
        try {
          const r = window.McExt.poll(id);
          if (r && r.charAt(0) === '\u0001') finish(r.slice(1));
        } catch (e) { }
      }, 100);
      try {
        window.McExt[method].apply(window.McExt, [id].concat(args || []));
      } catch (e) {
        done = true;
        clearTimeout(timer);
        clearInterval(iv);
        __mcCbMap.delete(id);
        reject(e);
      }
    });
  }

  /* 把「包名/包内路径」的行合并成一份资源包： (Merge the "package name / in-pack path" rows into one resource pack:)
   * 同一个包内路径只留一条 —— 版本号更高的包优先（vanilla_1.21.90 改了石头，就用新的那份），（* only one row per in-pack path -- the higher-version package wins (vanilla_1.21.90 changed stone, so the newer copy is used),）
   * 老版本里没被改过的方块照样保留。这样某个方块的材质更新后，旧图自然不再被用到。（* and blocks untouched in old versions are kept. So when a block's texture is updated, the old image naturally stops being used.） */
  function pkgVer(pkg) {
    if (!pkg) return [];
    const m = /^vanilla(?:_(\d+(?:\.\d+)*))?$/i.exec(pkg);
    if (m) return m[1] ? m[1].split('.').map(Number) : [0];
    return null;
  }
  function verCmp(a, b) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const x = a[i] || 0;
      const y = b[i] || 0;
      if (x !== y) return x - y;
    }
    return 0;
  }
  function mergePkgRows(rows) {
    const best = new Map();
    rows.forEach(function (r) {
      if (!r || !r.name) return;
      const i = r.name.indexOf('/');
      let pkg = '';
      let rel = r.name;
      if (i > 0 && /^(vanilla|chemistry|persona|oreui|editor-annotations|offhand_parity|beta|script_ui|platform_google)/i.test(r.name)) {
        pkg = r.name.slice(0, i);
        rel = r.name.slice(i + 1);
      }
      const v = pkgVer(pkg) || [-1];
      const cur = best.get(rel);
      if (!cur || verCmp(v, cur.v) >= 0) best.set(rel, { v: v, row: r, pkg: pkg });
    });
    const out = new Map();
    best.forEach(function (b, rel) { out.set(rel, b.row); });
    return out;
  }

  let __pickedApk = null;

  async function androidFindVanilla() {
    const label = $('glPackLabel');
    const rp = window.MCBE && window.MCBE.ResPack;
    const ex = window.McExt;
    const setL = function (t) { label.textContent = t; };
    const tick = function () { return new Promise(function (r) { setTimeout(r, 30); }); };
    if (__mcBusy) { setL('正在找，等这一步走完…'); return; }
    if (!rp || !V3.preview) { setL('材质包：先进 3D 预览再找'); return; }

    let allowed = false;
    try { allowed = !!ex.hasAllFiles(); } catch (e) { }
    if (!allowed) {
      setL('正在申请「所有文件访问」权限…');
      await tick();
      try { ex.requestAllFiles(); } catch (e) { }
      setL('去设置里打开「所有文件访问」，回来再点一次「自动找原版」');
      return;
    }

    __mcBusy = true;
    const tt = { scan: 0, list: 0 };
    try {
      setL('正在找安装包…');
      await tick();
      let raw = '';
      try { raw = ex.findPackages() || ''; }         /* 同步直调：不靠回调，不会有"超时"这种假故障 (Direct synchronous call: no callback, so no fake "timeout" failures) */
      catch (e) { setL('找安装包出错：' + (e.message || e)); return; }
      if (raw === '!denied') {
        setL('读不了下载目录：请到 设置→应用→特殊权限 打开「所有文件访问」');
        return;
      }
      const lines = (raw || '').split('\n').filter(Boolean);
      lines.forEach(function (l) { if (l.indexOf('#t=') === 0) tt.scan = parseInt(l.slice(3), 10) || 0; });
      const cands = [];
      let noRead = 0;
      lines.forEach(function (line) {
        if (!line || line.indexOf('#') === 0) return;
        const p = line.split('\t');
        if (!p[0] || p[0] === '!noread') { if (p[0] === '!noread') noRead++; return; }
        const path = p[0];
        const name = (p[2] || path.split('/').pop()).trim();
        /* 别把自己的安装包/压缩包当成游戏包（下载目录里经常躺着一个旧的工具箱 apk） (Do not mistake our own package / archive for a game package (an old toolbox apk often sits in the download folder)) */
        if (/mc[-_ ]?toolbox|mctoolbox|com\.doubao\.mctoolbox/i.test(name + ' ' + path)) return;
        cands.push({ path: path, size: parseInt(p[1], 10) || 0, name: name,
          split: path.indexOf('|') > 0,
          hint: /minecraft|bedrock|mcpe|mcpelauncher|我的世界|com\.mojang/i.test(name + ' ' + path) });
      });
      if (__pickedApk) {
        cands.unshift({ path: __pickedApk.path, size: __pickedApk.size, name: __pickedApk.name,
          split: false, hint: true });
        __pickedApk = null;
      }
      if (!cands.length) {
        if (noRead) setL('装是装了，但系统不让读游戏安装包（Android 11 的限制）。把游戏的 .apk 放进手机「下载」文件夹，再点一次');
        else setL('没找到安装包：把游戏的 .apk 放进手机「下载」文件夹，再点一次');
        return;
      }

      const order = cands.filter(function (c) { return c.hint; })
        .concat(cands.filter(function (c) { return !c.hint; })).slice(0, 5);

      const D = diagState();
      D.apk = order.map(function (c) {
        const parts = String(c.path).split('|');
        return { name: c.name, size: c.size, parts: parts.length, paths: parts };
      });

      for (let ci = 0; ci < order.length; ci++) {
        const c = order[ci];
        try {
        setL('(' + (ci + 1) + '/' + order.length + ') 看 ' + c.name + ' 有没有存好的贴图…');
        await tick();
        {
          /* 先看这个安装包是不是已经存过：大小和修改时间没变就算同一版 (First check whether this package was already stored: same size and modification time counts as the same version) */
          let st = 'none';
          try { st = String(ex.texStatus(c.path) || 'none'); } catch (e) { }
          var hadCache = st.indexOf('ok') === 0;
          var usedCache = hadCache;
          if (!usedCache) {
            setL('第一次遇到这个安装包，正在把贴图存下来（只这一回，以后直接用）…');
            await tick();
            const iv = setInterval(function () {
              try {
                const pg = String(ex.texProgress() || '');
                if (pg) setL('正在存贴图 ' + pg + ' …（只这一回，以后直接用）');
              } catch (e) { }
            }, 500);
            try {
              const pr = await mcCall('texExtract', [c.path], 300000);
              if (pr && pr.charAt(0) !== '!') {
                usedCache = true;
                const mm = /#t=(\d+)/.exec(String(pr)) || [];
                tt.extract = mm[1] ? parseInt(mm[1], 10) : 0;
                tt.count = parseInt(String(pr).replace('#t=' + (mm[1] || '0'), '').trim(), 10) || 0;
              } else setL('存贴图没成（' + String(pr || '').slice(1) + '），改成现读…');
            } catch (e) { usedCache = false; }
            clearInterval(iv);
          }

          var rows = [];
          if (usedCache) {
            const idx = String(ex.texList(c.path) || '');
            idx.split('\n').forEach(function (l) {
              if (!l) return;
              const q = l.split('\t');
              if (q[0] && q[1]) rows.push({ name: q[0], sha: q[1], size: 0 });
            });
          }

          if (rows.length) {
            const pngN = rows.filter(function (r) { return /\.(png|tga|jpe?g)$/i.test(r.name); }).length;
            diagState().rows = {
              total: rows.length, png: pngN, json: rows.length - pngN,
              sample: rows.map(function (r) { return r.name; }),
            };
          }
          var plain = new Map();
          if (rows.length) {
            var readCount = 0;
            /* 多版本目录合成一份：同一张图只留版本最高的那条 (Merge multiple version folders into one: keep only the highest version of each texture) */
            const merged = mergePkgRows(rows);
            rows = Array.from(merged.values());
            if (tt.count === undefined && rows.length) tt.count = rows.length;
            rows.forEach(function (r) {
              plain.set(r.name, {
                lazy: async function () {
                  /* 先按 sha 从存好的贴图里取； (Look up the stored textures by sha first;)
                     取不到（老缓存、名字对不上）就绕过缓存，直接从安装包里按路径读一遍 */
                  let b64 = null;
                  try { b64 = await mcCall('texRead', [c.path, r.sha], 25000); } catch (e) { b64 = null; }
                  if (!b64 || b64.charAt(0) === '!') {
                    try { b64 = await mcCall('readB64', [c.path, r.name], 25000); } catch (e) { b64 = null; }
                    if (b64 && b64.charAt(0) !== '!') tt.cacheMiss = (tt.cacheMiss || 0) + 1;
                  }
                  readCount++;
                  if (readCount % 4 === 0) setL('正在用存好的贴图（已 ' + readCount + ' 张）…');
                  if (!b64 || b64.charAt(0) === '!') { tt.readFail = (tt.readFail || 0) + 1; return null; }
                  return Uint8Array.from(atob(b64), function (ch) { return ch.charCodeAt(0); });
                },
              });
            });
          } else {
            /* 没有缓存就走老路：直接开安装包读 (on a cache miss take the old path: open the package and read) */
            setL('(' + (ci + 1) + '/' + order.length + ') 正在打开 ' + c.name + ' …（大安装包要几秒）');
            await tick();
            const listing = await mcCall('listZip', [c.path], 45000);
            if (!listing) continue;
            if (listing.indexOf('!') === 0) { setL('这个包打不开（' + listing.slice(1) + '），换下一个'); await tick(); continue; }
            const lns = listing.split('\n').filter(Boolean);
            lns.forEach(function (l) { if (l.indexOf('#t=') === 0) tt.list = parseInt(l.slice(3), 10) || 0; });
            rows = lns.filter(function (l) { return l.indexOf('#') !== 0; }).map(function (l) {
              const q = l.split('\t');
              return { name: q[0], size: parseInt(q[1], 10) || 0 };
            });
            if (!rows.length) continue;
            var rc2 = 0;
            rows.forEach(function (r) {
              plain.set(r.name, {
                lazy: async function () {
                  const b64 = await mcCall('readB64', [c.path, r.name], 25000);
                  rc2++;
                  if (rc2 % 3 === 0) setL('正在读贴图（已 ' + rc2 + ' 张）…');
                  if (!b64 || b64.charAt(0) === '!') { tt.readFail = (tt.readFail || 0) + 1; return null; }
                  return Uint8Array.from(atob(b64), function (ch) { return ch.charCodeAt(0); });
                },
              });
            });
          }
          if (!plain.size) continue;
          window.__mcUsedCache = hadCache;
        }

          const packed = new Map();
          const Br = window.MCBE && window.MCBE.BrArchive;
          const archs = rows.filter(function (r) { return /\.brarchive$/i.test(r.name); });
          for (let ai = 0; ai < archs.length; ai++) {
            const a = archs[ai];
            setL('正在拆封装包 ' + (ai + 1) + '/' + archs.length + ' …');
            await tick();
            try {
              let ab = null;
              try {
                const pe = plain.get(a.name);
                if (pe && pe.lazy) ab = await pe.lazy();     /* 走缓存时从存好的字节读 (With the cache, read from the stored bytes) */
              } catch (e) { ab = null; }
              if (!ab) {
                try {
                  const b64 = await mcCall('readB64', [c.path, a.name], 30000);
                  if (b64 && b64.charAt(0) !== '!') ab = Uint8Array.from(atob(b64), function (ch) { return ch.charCodeAt(0); });
                } catch (e) { }
              }
              if (!ab) { setL('封装包读不出来：' + a.name); await tick(); continue; }
              const res = Br.read(ab);
              try {
                diagState().arch.push({ name: a.name, entries: res.entries.size,
                  sample: Array.from(res.entries.keys()).slice(0, 8) });
              } catch (e2) { }
              let base = a.name.replace(/^.*__brarchive\//, '').replace(/\.brarchive$/i, '');
              if (/(^|\/)(__root__|root)$/i.test(base)) base = base.replace(/(^|\/)(__root__|root)$/i, '');
              res.entries.forEach(function (content, entry) {
                const full = base ? (base.replace(/\/+$/, '') + '/' + entry) : entry;
                packed.set(full.replace(/^\/+/, ''), content);
              });
            } catch (e) { console.warn('封装包展开失败：', a.name, e); }
          }

          const allNames = Array.from(plain.keys()).concat(Array.from(packed.keys()));
          let terName = null;
          for (const n of allNames) {
            if (/textures\/terrain_texture\.json$/i.test(n)) { terName = n; break; }
          }
          if (!terName) {
            /* 有的版本把地形清单放在别处：退一步，只要资源包里有 blocks 目录就当能用 (Some versions keep the terrain manifest elsewhere: as a fallback, any resource pack containing a blocks directory is usable) */
            const anyTex = allNames.some(function (n) { return /textures\/blocks\//i.test(n); });
            if (!anyTex) { setL('这个包里没有方块贴图，换下一个'); await tick(); continue; }
          }
          const root = (terName && plain.has(terName))
            ? terName.slice(0, terName.length - 'textures/terrain_texture.json'.length) : '';

          const files = new Map();
          plain.forEach(function (v, n) {
            if (root && n.indexOf(root) !== 0) return;
            const rel = root ? n.slice(root.length) : n;
            if (rel) files.set(rel, v);
          });
          packed.forEach(function (v, n) { if (n) files.set(n, v); });

          diagState().files = { count: files.size, sample: Array.from(files.keys()).slice(0, 40) };
          setL('正在拼贴图…');
          await tick();
          const pack = await rp.openFromFiles(files, c.name);
          try { diagState().pack = pack && pack.stats ? pack.stats : null; } catch (e3) { }
          V3.packs.push(pack);
          await applyPacks();
          /* 本地包对不上号时（名字不同、图被封装成别的结构）， (When local packs do not match (different names, images wrapped in another structure),)
             用官方示例包的图补齐 —— 这一步才是真正把贴图“用上” */
          let fromRemote = false;
          const wantN = (function () {
            const ns = (V3.volume && V3.volume.names) || [];
            const set = new Set();
            ns.forEach(function (n) { if (n) set.add(String(n).replace(/^minecraft:/, '')); });
            return set.size;
          })();
          if (realHits() <= Math.max(2, Math.round(wantN * 0.5))) {
            setL('本地包里贴图对不上（' + realHits() + ' 种），去官方示例包补图…');
            await tick();
            let rp2 = null;
            try {
              rp2 = await tryRemoteFill(function (t) { try { setL('补图：' + t); } catch (e) { } });
            } catch (e) { rp2 = null; }
            if (rp2) { fromRemote = true; setL('补好图了，正在拼贴图…'); await tick(); }
          }
          const got = V3.atlas ? V3.atlas.tiles.size : 0;
          if (got > 0) {
            const extra = window.__mcUsedCache
              ? '（用存好的贴图，没再解包）'
              : '（贴图已存好，下次直接用' + (tt.extract ? '，这次用了 ' + (tt.extract / 1000).toFixed(1) + 's' : '') + '）';
            const realN = realHits();
            if (realN <= 2) {
              try {
                const bx = $('glDiagBox');
                if (bx) { bx.textContent = diagDump(); bx.hidden = false; const db = $('glDiagBtn'); if (db) db.textContent = '收起'; }
              } catch (e) { }
            }
            const archN = (diagState().arch || []).length;
            setL('完成：' + c.name + extra + (fromRemote ? '·本地图对不上，已用官方示例包补图' : '') +
              ' · ' + atlasNote(V3.atlas) + packDiag(V3.atlas, tt) +
              (archN ? '（封装包 ' + archN + ' 个）' : ''));
          } else {
            if (!fromRemote) V3.packs.pop();
            /* 一条真贴图都没用上：直接把诊断摊开，省得再点一次 (not a single real texture was used: show the diagnostics straight away rather than making the user click again) */
            try {
              const bx = $('glDiagBox');
              if (bx) { bx.textContent = diagDump(); bx.hidden = false; const db = $('glDiagBtn'); if (db) db.textContent = '收起'; }
            } catch (e) { }
            if (fromRemote) {
              setL('本地包和官方示例包都没拼出贴图（多为没网/被墙）；诊断已在下面摊开');
              return;
            }
            continue;
          }
          try { ex.closeZip(); } catch (e) { }
          return;
        } catch (e) {
          console.warn('安卓读包失败：', c.name, e);
          setL('读 ' + c.name + ' 失败：' + (e.message || e));
          await tick();
        }
      }
      setL('找到 ' + order.length + ' 个包，但都没解析出贴图（可试「载入材质包」手选）');
    } finally {
      __mcBusy = false;
    }
  }

  /* 按当前已载入的包重新拼图集 (Rebuild the atlas from the packs currently loaded) */
  /* 命中情况的一句话说明：借图、灰块都讲清楚，别让人以为渲染坏了 (A one-line note on what matched: state borrowed textures and grey blocks explicitly so nobody thinks rendering broke) */
  function atlasNote(atlas) {
    if (!atlas) return '';
    const all = atlas.tiles ? atlas.tiles.size : 0;
    const nb = atlas.borrowed ? atlas.borrowed.size : 0;
    const nz = atlas.blank ? atlas.blank.length : 0;
    const real = Math.max(0, all - nz);
    let out = '命中 ' + real + ' 种';
    if (nb) out += '，其中 ' + nb + ' 种没自己图、借了同族方块的';
    if (nz) out += '，另 ' + nz + ' 种包里确实没有，用了替代色';
    return out;
  }

  /* 排查用：包里到底有多少张图、清单几条、读图失败几张，直接写在界面上 (For debugging: how many images the pack holds, how many manifest entries, how many failed to load, written on screen) */
  /* ---------------- 诊断 ---------------- (---------------- diagnostics ----------------)
     贴图没读出来时，光靠一句"命中 0 种"没法判断卡在哪。
     这里把每一步拿到了什么原样攒着，点「诊断」直接摊在页面上，
     用户截一张图就能看出是没权限、没拆开、还是名字对不上。 */
  function diagState() {
    if (!window.__mcDiag) window.__mcDiag = { apk: [], rows: null, arch: [], files: null, pack: null, atlas: null };
    return window.__mcDiag;
  }

  function diagDump() {
    const D = diagState();
    const out = [];
    out.push('【安装包】' + (D.apk.length ? '' : '（没走到这一步）'));
    D.apk.forEach(function (a) {
      out.push('  ' + a.name + '  ' + (a.size / 1048576).toFixed(1) + ' MB' + (a.parts ? '  ' + a.parts + ' 个包' : ''));
      (a.paths || []).forEach(function (p) { out.push('    · ' + p); });
    });
    if (D.rows) {
      out.push('【缓存清单】共 ' + D.rows.total + ' 条：图片 ' + D.rows.png + ' / 清单 ' + D.rows.json);
      if (D.rows.sample && D.rows.sample.length) out.push('  例：' + D.rows.sample.slice(0, 20).join('、'));
    }
    if (D.arch && D.arch.length) {
      out.push('【封装包】' + D.arch.length + ' 个');
      D.arch.forEach(function (a) {
        out.push('  ' + a.name + ' → ' + a.entries + ' 条' + (a.sample && a.sample.length ? '，例：' + a.sample.slice(0, 6).join('、') : ''));
      });
    }
    if (D.files) {
      out.push('【送进匹配的图】' + D.files.count + ' 个');
      if (D.files.sample && D.files.sample.length) out.push('  前几名：' + D.files.sample.slice(0, 20).join('、'));
    }
    if (D.pack) out.push('【解析结果】图片 ' + D.pack.png + '、清单 ' + D.pack.terrain + (D.pack.synthetic ? '（按文件名现推）' : '') + '、blocks ' + D.pack.blocks);
    try {
      const ex = window.McExt;
      if (ex && ex.texDiag) {
        const t = String(ex.texDiag() || '');
        if (t) out.push('【原生解包（上次）】\n' + t.slice(0, 3600));
      }
    } catch (e) { }
    if (D.atlas) out.push('【图集】共 ' + D.atlas.all + ' 格，命中 ' + D.atlas.real + '，替代 ' + D.atlas.blank);
    if (D.want && D.want.length) out.push('【要找的方块】' + D.want.slice(0, 42).join('、'));
    return out.join('\n');
  }

  function packDiag(atlas, tt) {
    if (!atlas) return '';
    const d = atlas.diag || {};
    const packs = d.packs || [];
    const p = packs[packs.length - 1] || {};
    const bits = [];
    if (p.png != null && p.png !== undefined) bits.push('包里 ' + p.png + ' 张图');
    if (p.terrain != null && p.terrain !== undefined) bits.push((p.synthetic ? '清单按文件名推 ' : '清单 ') + p.terrain + ' 条');
    if (d.missFile) bits.push('名字对上了但找不到文件 ' + d.missFile);
    if (tt && tt.readFail) bits.push('读图失败 ' + tt.readFail);
    if (d.decodeFail) bits.push('图解不开 ' + d.decodeFail);
    return bits.length ? '（' + bits.join('，') + '）' : '';
  }

  async function applyPacks() {
    const rp = window.MCBE && window.MCBE.ResPack;
    if (!rp || !V3.preview) return;
    const names = (V3.volume && V3.volume.names) || [];
    const list = names.filter(function (n, i) { return i > 0 && n; });
    const built = V3.packs.filter(function (p) { return p && p.files; });
    if (!built.length) {
      V3.preview.clearAtlas();
      V3.atlas = null;
      V3.preview.rebuild();
      requestGlDraw();
      return;
    }
    if (built.length !== V3.packs.length) V3.packs = built;   /* 占位项在真包进来后就没用了 (Placeholder entries are useless once a real pack arrives) */
    const atlas = await rp.buildAtlas(V3.packs, list);
    V3.preview.setAtlas(atlas.canvas, atlas.tiles);
    V3.atlas = atlas;
    try {
      const D = diagState();
      D.want = list.slice();
      D.atlas = { all: atlas.tiles.size, real: Math.max(0, atlas.tiles.size - (atlas.blank ? atlas.blank.length : 0)),
        blank: atlas.blank ? atlas.blank.length : 0 };
    } catch (e) { }
    refreshGl();
    saveAtlasCache(atlas, V3.packs.map(function (p) { return p.name; }));
  }

  /* ---------------- 官方示例包补图 ---------------- (---------------- filling gaps from the official sample pack ----------------)
   * 本地安装包里拆出来的贴图常常对不上名字（尤其 1.26 之后把图封进 .brarchive、（* Textures unpacked from a local installation package often do not match names (especially after 1.26, which seals images in .brarchive,）
   * 各家渠道的包结构还不一样），这时不该让人去研究解包：Mojang 公开仓库里就有（* and pack structures differ between distribution channels), and users should not have to study unpacking: Mojang publishes）
   * 官方示例资源包，按名字取那张 16×16 的小图就行。（* an official sample resource pack, so just fetch that 16x16 image by name.）
   * 垫在最底下，用户自己的材质包优先级仍然最高。（* Sits at the very bottom; the user's own resource packs still win.） */
  let __remotePack = null;
  async function tryRemoteFill(onStep) {
    const R = window.MCBE && window.MCBE.RemotePack;
    const rp = window.MCBE && window.MCBE.ResPack;
    if (!R || !rp || !V3.preview) return null;
    if (__remotePack) return __remotePack;
    let map = null;
    try { map = await R.files(onStep); } catch (e) { map = null; }
    if (!map || !map.size) return null;
    let pack = null;
    try { pack = await rp.openFromFiles(map, R.NAME); } catch (e) { pack = null; }
    if (!pack) return null;
    V3.packs.unshift(pack);
    __remotePack = pack;
    await applyPacks();
    /* 第一遍会有几张名字对不上的（比如树叶分成了 _opaque 那套）： (The first pass misses a few names (leaves, for instance, were split into the _opaque set):)
       上一遍没下到的已经从文件表里摘掉了，再拼一次就退到别的候选名 */
    try {
      const st1 = R.stats ? R.stats() : null;
      if (st1 && st1.miss > 0) await applyPacks();
    } catch (e) { }
    return pack;
  }

  /* 真正命中几张（不算替代色） (How many genuinely matched (substitute colours not counted)) */
  function realHits() {
    if (!V3.atlas) return 0;
    const all = V3.atlas.tiles ? V3.atlas.tiles.size : 0;
    const nz = V3.atlas.blank ? V3.atlas.blank.length : 0;
    return Math.max(0, all - nz);
  }

  /* 清掉所有材质包，回到灰模 (Clear every resource pack and go back to the grey model) */
  async function clearPacks() {
    V3.packs = [];
    __remotePack = null;
    if ($('glPackLabel')) $('glPackLabel').textContent = '材质包：未载入（灰模）';   /* 先改字，别让人以为卡住 (Change the label first so nobody thinks it is stuck) */
    try { await GlCache.clear(); } catch (e) { }
    if (V3.preview) V3.preview.clearAtlas();
    V3.atlas = null;
    if (V3.preview) { refreshGl(); }
  }

  window.MCBE.ChunkEditUI = {
    restoreAtlasCache: restoreAtlasCache,
    loadPackFolder: loadPackFolder,
    autoFindVanilla: autoFindVanilla,
    androidFindVanilla: androidFindVanilla,
    GlCache: GlCache,
    applyPacks: applyPacks,
    tryRemoteFill: tryRemoteFill,
    realHits: realHits,
    clearPacks: clearPacks,
    loadPackFile: loadPack,
    state: V3,
  };

  window.addEventListener('resize', function () {
    if (state.mode !== '3d' || !V3.preview) return;
    V3.preview.resize();
    requestGlDraw();
  });

  /* ---------------- 控件 ---------------- (---------------- controls ----------------) */
  function syncWorldNav() {
    $('worldNav').hidden = state.mode !== 'world';
  }

  $('mode').addEventListener('change', function () {
    state.mode = $('mode').value;
    $('yField').hidden = state.mode !== 'layer';
    syncWorldNav();
    if (state.mode === 'world') {
      worldCache.clear();
      $('viewTitle').textContent = '世界总览 · 4×4 区块一屏';
    } else if (state.mode === '3d') {
      const r = glChunkRange();
      $('viewTitle').textContent = '3D 预览 · ' + (r ? ('区块 (' + r.cx + ',' + r.cz + ') 起 ' + r.n + '×' + r.n) : '还没有区块');
      $('volumeInfo').textContent = '—';
    } else if (state.current) {
      $('viewTitle').textContent = dimName(state.current.dim) + ' · 区块 (' + state.current.x + ',' + state.current.z + ')';
    }
    render();
  });

  $('wUp').addEventListener('click', function () { moveWorld(0, -1); });
  $('wDown').addEventListener('click', function () { moveWorld(0, 1); });
  $('wLeft').addEventListener('click', function () { moveWorld(-1, 0); });
  $('wRight').addEventListener('click', function () { moveWorld(1, 0); });
  $('wHome').addEventListener('click', function () {
    const lim = worldLimit();
    world.cx = lim.bounds.minX;
    world.cz = lim.bounds.minZ;
    renderWorld();
  });

  document.addEventListener('keydown', function (event) {
    if (state.mode !== 'world' || !$('workspace') || $('workspace').hidden) return;
    const tag = (event.target && event.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (event.key === 'ArrowLeft') { moveWorld(-1, 0); event.preventDefault(); }
    else if (event.key === 'ArrowRight') { moveWorld(1, 0); event.preventDefault(); }
    else if (event.key === 'ArrowUp') { moveWorld(0, -1); event.preventDefault(); }
    else if (event.key === 'ArrowDown') { moveWorld(0, 1); event.preventDefault(); }
  });
  $('y').addEventListener('input', function () {
    state.y = Number($('y').value);
    $('yOut').textContent = String(state.y);
    render();
  });

  Names.load('zh_CN').then(function () {
    const select = $('locale');
    select.innerHTML = Names.locales().map(function (loc) {
      return '<option value="' + loc.code + '">' + escapeHtml(loc.native) + '</option>';
    }).join('');
    select.value = Names.getLocale();
    render();
  });
  $('locale').addEventListener('change', function () {
    Names.load($('locale').value).then(function () { render(); });
  });

  /* ---------------- 方块选择 ---------------- (---------------- block picker ----------------) */
  function allIds() {
    const list = window.MCBE_VANILLA_IDS;
    if (Array.isArray(list)) return list;
    if (list && typeof list.length === 'number') return Array.prototype.slice.call(list);
    return [];
  }

  function renderBlockList() {
    const query = $('blockQ').value.trim().toLowerCase();
    const locale = Names.getLocale();
    const ids = allIds();
    const rows = [];
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const name = Names.nameFor(id, locale);
      if (query && id.toLowerCase().indexOf(query) < 0 && String(name).toLowerCase().indexOf(query) < 0) continue;
      rows.push('<div class="block-row" data-id="' + escapeHtml(id) + '">' +
        '<span>' + escapeHtml(name || id) + '</span><span class="id">' + escapeHtml(id) + '</span></div>');
      if (rows.length >= 300) break;
    }
    $('blockList').innerHTML = rows.join('') || '<div class="block-row muted">没找到，换个关键词</div>';
  }

  $('pickBlock').addEventListener('click', function () {
    renderBlockList();
    const dialog = $('picker');
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  });
  $('pickerClose').addEventListener('click', function () {
    const dialog = $('picker');
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  });
  $('blockQ').addEventListener('input', renderBlockList);
  /* 译名是从官方语言文件现取的，取到了就刷新一次已打开的方块列表 (names arrive asynchronously; refresh the open picker) */
  document.addEventListener('mcvanilla:ready', function () {
    const dlg = $('picker');
    if (dlg && (dlg.open || dlg.hasAttribute('open'))) renderBlockList();
  });
  $('blockList').addEventListener('click', function (event) {
    const row = event.target.closest('.block-row');
    if (!row || !row.dataset.id) return;
    state.picked = row.dataset.id;
    $('pickedName').textContent = Names.label(state.picked, Names.getLocale()) + ' · ' + state.picked;
    $('editHint').textContent = '已选 ' + Names.label(state.picked, Names.getLocale()) + '。切到「按 Y 切层」后点格子放置。';
    $('pickerClose').click();
  });

  /* ---------------- 打开入口 ---------------- (---------------- open entry ----------------) */
  $('pick').addEventListener('click', function () { $('file').click(); });
  $('file').addEventListener('change', function () { openFile($('file').files[0]); });
  $('cancel').addEventListener('click', function () {
    if (state.abort) state.abort.abort();
  });
  ['dragenter', 'dragover'].forEach(function (type) {
    $('drop').addEventListener(type, function (event) {
      event.preventDefault();
      $('drop').classList.add('drag');
    });
  });
  ['dragleave', 'drop'].forEach(function (type) {
    $('drop').addEventListener(type, function (event) {
      event.preventDefault();
      $('drop').classList.remove('drag');
    });
  });
  $('drop').addEventListener('drop', function (event) {
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) openFile(file);
  });
  $('close').addEventListener('click', function () {
    if (window.parent && window.parent !== window && window.parent.mctCloseChunkEdit) {
      window.parent.mctCloseChunkEdit();
    }
  });

  /* 嵌在 LevelDB 查看器里时，存档字节由父页面用 postMessage 递进来 (When embedded in the LevelDB viewer, the save bytes are posted in by the parent page via postMessage) */
  window.addEventListener('message', function (event) {
    const data = event.data;
    if (!data || data.type !== 'mct-world' || !data.bytes) return;
    if (window.mctI18nApply && (data.lang || data.langEn)) window.mctI18nApply(data.lang, data.locale, data.langEn, data.langTw);
    let bytes = data.bytes;
    if (bytes instanceof ArrayBuffer) bytes = new Uint8Array(bytes);
    else if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    openBytes(String(data.name || 'world'), new Uint8Array(bytes), {
      x: data.x, y: data.y, z: data.z,
    });
  });

})();
