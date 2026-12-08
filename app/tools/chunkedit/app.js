/* 区块编辑器：读一个基岩存档，按区块画地表/切层图，可以就地换方块。
 * 编辑只写进内存，保存时由 Save.build 往 db 日志追加一条批次并回读核对，
 * 原档不动，产出 <名字>-edited.mcworld。 */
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
    abort: null,
    cells: [],
  };

  if (window.parent && window.parent !== window) document.body.classList.add('embedded');

  function dimName(dim) { return DIMS[dim] || ('维度 ' + dim); }

  function status(text) { $('state').textContent = text; }

  /* ---------------- 打开存档 ---------------- */
  async function openFile(file, jump) {
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    return openBytes(file.name, bytes, jump);
  }

  async function openBytes(name, bytes, jump) {
    $('openZone').querySelector('.drop').hidden = true;
    $('progress').hidden = false;
    $('pfill').style.width = '6%';
    $('plabel').textContent = '读取 ' + name + '…';
    state.abort = new AbortController();
    status('读取中：' + name);
    try {
      const session = await window.MCBE.openBuffer(name, bytes, {
        signal: state.abort.signal,
        onProgress: function (info) {
          const label = window.MCBE.LevelDB.describeProgress(info);
          $('plabel').textContent = label;
          const total = info.total || 0;
          const part = total ? Math.min(1, (info.done || 0) / total) : 0.15;
          $('pfill').style.width = Math.round(6 + part * 90) + '%';
        },
      });
      state.session = session;
      state.chunks = (session.chunks || []).slice();
      state.cache.clear();
      state.history = [];
      $('progress').hidden = true;
      $('workspace').hidden = false;
      $('chunkCount').textContent = state.chunks.length + ' 个';
      status(name + ' · ' + state.chunks.length + ' 个区块');
      renderChunks();
      updateEditState();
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
    } catch (e) {
      $('progress').hidden = true;
      $('openZone').querySelector('.drop').hidden = false;
      status('打开失败');
      $('plabel').textContent = (e && e.message) || String(e);
      $('progress').hidden = false;
      $('pfill').style.width = '0';
    }
  }

  /* ---------------- 区块列表 ---------------- */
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
    renderChunks();
    render();
  }

  /* ---------------- 区块数据 ---------------- */
  /* 子区块的键是确定的：x(4) z(4) [dim(4)] 0x2f sub(1)。
     openBuffer 为了读文字把子区块挡在 records 之外，但 sections 里留着原始字节，
     所以这里按键格式自己拼键，写回时正好覆盖同一条记录。 */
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

  /* ---------------- 绘制 ---------------- */
  const CELL = 32;

  function render() {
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
            if (column) counts.set(column.name, (counts.get(column.name) || 0) + 1);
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
      const color = window.MCBE.Overview.colorFor(name) || '#1a2230';
      const percent = Math.round(row[1] / total * 100);
      const label = Names.label(name, locale);
      const raw = String(name);
      const id = label === raw ? '' : '<span class="id">' + escapeHtml(raw) + '</span>';
      return '<div class="item"><span class="sw" style="background:' + color + '"></span>' +
        '<span>' + escapeHtml(label) + '</span>' + id +
        '<span class="spacer"></span><span class="muted">' + percent + '%</span></div>';
    }).join('') || '<div class="item muted">这一层是空的</div>';
  }

  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  /* ---------------- 悬停 ---------------- */
  const map = $('map');
  function cellAt(event) {
    const rect = map.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) / rect.width * 16);
    const z = Math.floor((event.clientY - rect.top) / rect.height * 16);
    if (x < 0 || z < 0 || x > 15 || z > 15) return null;
    return { x: x, z: z, cell: state.cells[z * 16 + x] };
  }
  map.addEventListener('pointermove', function (event) {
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

  map.addEventListener('click', function (event) {
    if (state.mode !== 'layer') {
      $('editHint').textContent = '地表俯视只查看。要改方块，先在上面的模式里切到「按 Y 切层」。';
      return;
    }
    const hit = cellAt(event);
    if (!hit) return;
    const chunk = state.current;
    const sub = Math.floor(state.y / 16);
    const decoded = decodedAt(chunk, sub);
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

  /* ---------------- 撤销 / 保存 ---------------- */
  function updateEditState() {
    $('editCount').textContent = '改动 ' + state.history.length + ' 格';
    $('undo').disabled = !state.history.length;
    $('save').disabled = !state.history.length;
  }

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
    if (!state.history.length) return;
    const out = $('saveState');
    out.hidden = false;
    out.className = 'save-state';
    out.textContent = '正在写回…';
    $('save').disabled = true;
    try {
      const touched = new Set();
      state.history.forEach(function (edit) { touched.add(terrainRecords(edit.chunk).decoded.get(edit.sub)); });
      touched.forEach(function (decoded) {
        if (!decoded || !decoded.record) return;
        decoded.record.raw = Edit.encode(decoded);
        decoded.record.dirty = true;
      });
      for (let i = 0; i < state.history.length; i++) {
        const edit = state.history[i];
        const decoded = terrainRecords(edit.chunk).decoded.get(edit.sub);
        if (!decoded) continue;
        if (!Edit.verify(decoded.record.raw, edit.x, edit.y & 15, edit.z, edit.after)) {
          throw new Error('回读核对失败：第 ' + (i + 1) + ' 处改动没写进去，已中止');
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
      out.className = 'save-state ok';
      out.textContent = '已生成 ' + built.name + '（' + Math.round(built.bytes.length / 1024) + ' KB）。原档没动，替换前先在游戏里试一下。';
    } catch (e) {
      out.className = 'save-state err';
      out.textContent = '保存失败：' + ((e && e.message) || e);
    } finally {
      $('save').disabled = false;
    }
  });

  /* ---------------- 控件 ---------------- */
  $('mode').addEventListener('change', function () {
    state.mode = $('mode').value;
    $('yField').hidden = state.mode !== 'layer';
    render();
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

  /* ---------------- 方块选择 ---------------- */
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
  $('blockList').addEventListener('click', function (event) {
    const row = event.target.closest('.block-row');
    if (!row || !row.dataset.id) return;
    state.picked = row.dataset.id;
    $('pickedName').textContent = Names.label(state.picked, Names.getLocale()) + ' · ' + state.picked;
    $('editHint').textContent = '已选 ' + Names.label(state.picked, Names.getLocale()) + '。切到「按 Y 切层」后点格子放置。';
    $('pickerClose').click();
  });

  /* ---------------- 打开入口 ---------------- */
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

  /* 嵌在 LevelDB 查看器里时，存档字节由父页面用 postMessage 递进来 */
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
