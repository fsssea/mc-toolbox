/* ===================================================================
 * 扩展工坊（devstudio）—— 在软件里造软件（* Extension studio (devstudio) -- build software inside the software）
 * 两种玩法：（* Two ways to work:）
 *   可视化：一列动作块，从上往下执行（* Visual: a column of action blocks executed top to bottom）
 *   纯代码：直接写函数体，参数 ctx（* Code only: write the function body directly, parameter ctx）
 * 保存 → 点「加载并重启」→ 整个 app 重开，工具中心里多出一张卡片（* Save -> click "load and restart" -> the app reopens with a new card in the tool centre）
 * 数据存 localStorage：mct.dev.plugins.v1（和 js/dev-kernel.js 同一份）（* Data lives in localStorage: mct.dev.plugins.v1 (the same store as js/dev-kernel.js)）
 * =================================================================== */
(function () {
  'use strict';

  var KEY = 'mct.dev.plugins.v1';
  var cur = null;          /* 当前编辑的扩展 (The extension currently being edited) */
  var curMode = 'viz';

  /* ---------------- 组件库 ---------------- (---------------- component library ----------------) */
  var DEFS = {
    toast: { name: '弹一句提示', fields: [{ k: 'text', t: 'text', ph: '要显示的文字' }] },
    alert: { name: '弹对话框', fields: [{ k: 'text', t: 'text', ph: '要问的文字' }] },
    copy: { name: '复制文本', fields: [{ k: 'text', t: 'text', ph: '复制什么' }] },
    url: { name: '打开网址', fields: [{ k: 'url', t: 'text', ph: 'https://…' }] },
    tool: {
      name: '打开内置工具', fields: [{
        k: 'tool', t: 'select', opts: [['hub', '工具中心'], ['seedmap', '种子查询器'],
          ['chunkedit', '区块查看器'], ['worldtext', '文字索引'], ['devstudio', '扩展工坊']]
      }]
    },
    panel: { name: '弹出面板', fields: [{ k: 'title', t: 'text', ph: '标题' }, { k: 'html', t: 'area', ph: '<b>任意 HTML</b>' }] },
    set: { name: '存一个值', fields: [{ k: 'key', t: 'text', ph: '键' }, { k: 'value', t: 'text', ph: '值' }] },
    get: { name: '读出并提示', fields: [{ k: 'key', t: 'text', ph: '键' }] },
    counter: { name: '计数 +1', fields: [{ k: 'key', t: 'text', ph: '计数键' }, { k: 'label', t: 'text', ph: '提示前缀' }] },
    code: { name: '代码片段', fields: [{ k: 'code', t: 'area', ph: 'ctx.toast("hi")' }] }
  };

  /* ---------------- 存储 ---------------- (---------------- storage ----------------) */
  function read() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return [];
      var a = JSON.parse(raw);
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function write(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); return true; }
    catch (e) { alert('存不下：浏览器存储满了或被禁用了'); return false; }
  }
  function kernel() {
    try { return (window.parent && window.parent.MCTDev) || window.MCTDev || null; } catch (e) { return null; }
  }

  /* ---------------- 块 → 代码（父页有就用父页的，保证一条路） ---------------- (---------------- blocks -> code (use the parent page's when present, so there is one path) ----------------) */
  function localCompile(blocks) {
    var out = [];
    (blocks || []).forEach(function (b) {
      if (!b || !b.type) return;
      var t = b.type;
      if (t === 'toast') out.push('ctx.toast(' + JSON.stringify(String(b.text || '')) + ');');
      else if (t === 'alert') out.push('ctx.alert(' + JSON.stringify(String(b.text || '')) + ');');
      else if (t === 'copy') out.push('ctx.copy(' + JSON.stringify(String(b.text || '')) + ');');
      else if (t === 'url') out.push('ctx.openUrl(' + JSON.stringify(String(b.url || '')) + ');');
      else if (t === 'tool') out.push('ctx.open(' + JSON.stringify(String(b.tool || 'hub')) + ');');
      else if (t === 'panel') out.push('ctx.panel(' + JSON.stringify(String(b.title || '面板')) + ', ' + JSON.stringify(String(b.html || '')) + ');');
      else if (t === 'set') out.push('ctx.set(' + JSON.stringify(String(b.key || '')) + ', ' + JSON.stringify(String(b.value || '')) + ');');
      else if (t === 'get') out.push('ctx.toast(' + JSON.stringify(String(b.key || '') + ' = ') + ' + String(ctx.get(' + JSON.stringify(String(b.key || '')) + ') || \'(空)\'));');
      else if (t === 'counter') out.push('(function(){var k=' + JSON.stringify(String(b.key || 'count')) + ';var v=(Number(ctx.get(k))||0)+1;ctx.set(k,v);ctx.toast(' + JSON.stringify(String(b.label || '计数') + '：') + ' + v);})();');
      else if (t === 'code') out.push(String(b.code || ''));
    });
    if (!out.length) out.push('ctx.toast(\'这个扩展还没加动作\');');
    return out.join('\n');
  }
  function compile(blocks) {
    var k = kernel();
    if (k && typeof k.blocksToCode === 'function') { try { return k.blocksToCode(blocks); } catch (e) { } }
    return localCompile(blocks);
  }

  /* ---------------- DOM ---------------- */
  var $ = function (id) { return document.getElementById(id); };
  var elItems = $('items'), elEmpty = $('empty'), elForm = $('form'), elBlocks = $('blocks');
  var elCode = $('code'), elViz = $('vizBox'), elCodeBox = $('codeBox');

  /* ---------------- 列表 ---------------- (---------------- list ----------------) */
  function renderList() {
    var list = read();
    $('cnt').textContent = list.length;
    elItems.innerHTML = '';
    list.forEach(function (p) {
      var d = document.createElement('div');
      d.className = 'item' + (cur && cur.id === p.id ? ' on' : '');
      d.setAttribute('data-id', p.id);
      d.innerHTML = '<div class="ic">' + esc(p.icon || '✦') + '</div>' +
        '<div class="tx"><b>' + esc(p.name || '未命名') + '</b><span>' +
        esc(p.mode === 'code' ? '代码' : (p.blocks ? p.blocks.length + ' 个动作' : '可视化')) + '</span></div>' +
        '<div class="dot' + (p.enabled ? '' : ' off') + '"></div>';
      elItems.appendChild(d);
    });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------------- 编辑区 ---------------- (---------------- edit area ----------------) */
  function openPlugin(p) {
    cur = JSON.parse(JSON.stringify(p));
    curMode = cur.mode === 'code' ? 'code' : 'viz';
    elEmpty.classList.add('hide');
    elForm.classList.remove('hide');
    $('fName').value = cur.name || '';
    $('fIcon').value = cur.icon || '';
    $('fDesc').value = cur.desc || '';
    elCode.value = cur.code || '';
    setMode(curMode, true);
    renderBlocks();
    renderList();
    $('tip').textContent = cur.enabled ? '' : '这个扩展当前是停用状态，保存后就启用。';
  }

  function setMode(m, silent) {
    curMode = m;
    Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-mode') === m);
    });
    elViz.classList.toggle('hide', m !== 'viz');
    elCodeBox.classList.toggle('hide', m !== 'code');
    if (m === 'code' && !silent) {
      if (!elCode.value.trim() || (cur && cur.mode === 'viz')) {
        elCode.value = compile(cur.blocks);
      }
    }
    if (cur) cur.mode = m;
  }

  function renderBlocks() {
    elBlocks.innerHTML = '';
    var blocks = (cur && cur.blocks) || [];
    if (!blocks.length) {
      elBlocks.innerHTML = '<div class="muted sm">还没动作。用下面「+ 加一个动作」开始。</div>';
      return;
    }
    blocks.forEach(function (b, i) {
      var def = DEFS[b.type];
      var card = document.createElement('div');
      card.className = 'blk';
      card.setAttribute('data-bi', String(i));
      var h = '<div class="blkhd"><span class="no">#' + (i + 1) + '</span><b>' +
        esc(def ? def.name : b.type) + '</b><span class="sp"></span>' +
        '<button data-act="up" type="button">↑</button>' +
        '<button data-act="down" type="button">↓</button>' +
        '<button data-act="del" type="button">✕</button></div>';
      if (def) {
        def.fields.forEach(function (f) {
          var val = esc(b[f.k] == null ? '' : b[f.k]);
          if (f.t === 'area') {
            h += '<textarea data-k="' + f.k + '" placeholder="' + esc(f.ph || '') + '">'
              + (b[f.k] == null ? '' : esc(b[f.k])) + '</textarea>';
          } else if (f.t === 'select') {
            h += '<select data-k="' + f.k + '">' + (f.opts || []).map(function (o) {
              return '<option value="' + esc(o[0]) + '"' + (String(b[f.k] || '') === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
            }).join('') + '</select>';
          } else {
            h += '<input type="text" data-k="' + f.k + '" value="' + val + '" placeholder="' + esc(f.ph || '') + '">';
          }
        });
      }
      card.innerHTML = h;
      elBlocks.appendChild(card);
    });
  }

  /* ---------------- 事件：块内输入 ---------------- (---------------- event: input inside a block ----------------) */
  elBlocks.addEventListener('input', function (e) {
    var t = e.target;
    if (!t.getAttribute) return;
    var k = t.getAttribute('data-k');
    if (!k) return;
    var card = t.closest ? t.closest('.blk') : null;
    if (!card) return;
    var i = Number(card.getAttribute('data-bi'));
    if (!cur.blocks[i]) return;
    cur.blocks[i][k] = t.value;
  });
  elBlocks.addEventListener('change', function (e) {
    var t = e.target;
    if (t.tagName === 'SELECT' && t.getAttribute('data-k')) {
      var card = t.closest('.blk');
      var i = Number(card.getAttribute('data-bi'));
      cur.blocks[i][t.getAttribute('data-k')] = t.value;
    }
  });
  elBlocks.addEventListener('click', function (e) {
    var b = e.target;
    if (!b.getAttribute || !b.getAttribute('data-act')) return;
    var card = b.closest('.blk');
    var i = Number(card.getAttribute('data-bi'));
    var act = b.getAttribute('data-act');
    if (act === 'del') cur.blocks.splice(i, 1);
    else if (act === 'up' && i > 0) {
      var tmp = cur.blocks[i - 1]; cur.blocks[i - 1] = cur.blocks[i]; cur.blocks[i] = tmp;
    } else if (act === 'down' && i < cur.blocks.length - 1) {
      var t2 = cur.blocks[i + 1]; cur.blocks[i + 1] = cur.blocks[i]; cur.blocks[i] = t2;
    }
    renderBlocks();
  });

  /* ---------------- 添加动作 ---------------- (---------------- add action ----------------) */
  (function initAddSel() {
    var sel = $('addSel');
    Object.keys(DEFS).forEach(function (k) {
      var o = document.createElement('option');
      o.value = k;
      o.textContent = DEFS[k].name;
      sel.appendChild(o);
    });
  })();
  $('btnAdd').addEventListener('click', function () {
    if (!cur) return;
    var t = $('addSel').value;
    var b = { type: t };
    (DEFS[t].fields || []).forEach(function (f) {
      b[f.k] = f.t === 'select' ? f.opts[0][0] : '';
    });
    cur.blocks = cur.blocks || [];
    cur.blocks.push(b);
    renderBlocks();
    try { if (elBlocks.lastChild) elBlocks.lastChild.scrollIntoView({ block: 'nearest' }); } catch (e) { }
  });

  /* ---------------- 列表点击 ---------------- (---------------- list clicks ----------------) */
  elItems.addEventListener('click', function (e) {
    var d = e.target.closest ? e.target.closest('.item') : null;
    if (!d) return;
    var id = d.getAttribute('data-id');
    var p = read().filter(function (x) { return x.id === id; })[0];
    if (p) openPlugin(p);
  });

  /* ---------------- 新建 ---------------- (---------------- new ----------------) */
  $('btnNew').addEventListener('click', function () {
    var p = {
      id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: '新扩展',
      icon: '✦',
      desc: '我刚做的工具',
      mode: 'viz',
      blocks: [{ type: 'toast', text: '扩展跑起来了' }],
      code: '',
      enabled: true,
      fails: 0,
      created: Date.now()
    };
    openPlugin(p);
    $('fName').focus();
    $('fName').select && $('fName').select();
  });

  /* ---------------- 保存 ---------------- (---------------- save ----------------) */
  function collect() {
    if (!cur) return null;
    cur.name = ($('fName').value || '').trim() || '未命名';
    cur.icon = ($('fIcon').value || '').trim().slice(0, 2) || '✦';
    cur.desc = ($('fDesc').value || '').trim();
    cur.mode = curMode;
    if (curMode === 'code') cur.code = elCode.value;
    cur.enabled = true;
    cur.fails = 0;
    cur.updated = Date.now();
    return cur;
  }
  function save(silent) {
    var p = collect();
    if (!p) return null;
    var list = read();
    var i = -1;
    for (var k = 0; k < list.length; k++) if (list[k].id === p.id) { i = k; break; }
    if (i >= 0) list[i] = p; else list.push(p);
    if (!write(list)) return null;
    renderList();
    $('tip').textContent = '已保存 · ' + new Date().toLocaleTimeString();
    if (!silent) toastLocal('已保存');
    var kk = kernel();
    if (kk && kk.injectCards) { try { kk.injectCards(); } catch (e) { } }
    return p;
  }

  $('btnSave').addEventListener('click', function () { save(false); });

  /* ---------------- 试跑 ---------------- (---------------- dry run ----------------) */
  $('btnPreview').addEventListener('click', function () {
    var p = save(true);
    if (!p) return;
    var kk = kernel();
    if (kk && kk.run) {
      var r = kk.run(p);
      if (r && !r.ok) $('tip').textContent = '跑出错了：' + r.msg;
      else $('tip').textContent = '跑完了，看屏幕上的提示';
    } else {
      $('tip').textContent = '没连上主程序，只能保存';
    }
  });

  /* ---------------- 加载并重启 ---------------- (---------------- load and restart ----------------) */
  $('btnLoad').addEventListener('click', function () {
    var p = save(true);
    if (!p) return;
    var kk = kernel();
    if (kk && kk.clearSafe) kk.clearSafe();
    if (kk && kk.toast) kk.toast('正在重启，稍等…');
    $('tip').textContent = '正在重启…';
    setTimeout(function () {
      if (kk && kk.restart) kk.restart('扩展加载');
      else location.reload();
    }, 420);
  });

  /* ---------------- 删除 ---------------- (---------------- delete ----------------) */
  $('btnDel').addEventListener('click', function () {
    if (!cur) return;
    if (!confirm('删掉「' + (cur.name || '未命名') + '」？删了要重启才会从工具中心消失。')) return;
    var list = read().filter(function (x) { return x.id !== cur.id; });
    write(list);
    cur = null;
    elForm.classList.add('hide');
    elEmpty.classList.remove('hide');
    renderList();
  });

  /* ---------------- 导入 / 导出 ---------------- (---------------- import / export ----------------) */
  function modalText(title, text) {
    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:99;background:rgba(0,0,0,.72);display:flex;' +
      'align-items:center;justify-content:center;padding:14px';
    wrap.innerHTML = '<div style="width:100%;max-width:520px;background:var(--bg2,#111a26);border:1px solid var(--line3,#22304a);' +
      'border-radius:12px;padding:12px"><b style="font-size:13px">' + esc(title) + '</b>' +
      '<textarea id="mTx" style="width:100%;min-height:180px;margin-top:8px;background:var(--code,#0d141d);color:var(--fg,#d7e2f2);' +
      'border:1px solid var(--panel,#202b3a);border-radius:8px;padding:8px;font:11.5px/1.5 ui-monospace,monospace"></textarea>' +
      '<div style="display:flex;gap:8px;margin-top:8px">' +
      '<button id="mCp" style="flex:1;background:var(--hover,#1c2533)">复制</button>' +
      '<button id="mOk2" style="flex:1;background:#2f6fd0">确定</button>' +
      '<button id="mX" style="flex:1;background:var(--hover,#1c2533)">关闭</button></div></div>';
    document.body.appendChild(wrap);
    var tx = wrap.querySelector('#mTx');
    tx.value = text || '';
    wrap.querySelector('#mCp').onclick = function () {
      tx.select();
      try { document.execCommand('copy'); } catch (e) { }
    };
    wrap.querySelector('#mOk2').onclick = function () {
      var v = tx.value;
      wrap.remove();
      try {
        var arr = JSON.parse(v);
        if (!Array.isArray(arr)) arr = [arr];
        var list = read();
        arr.forEach(function (p) {
          if (!p || !p.name) return;
          p.id = p.id || ('p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
          p.enabled = p.enabled !== false;
          var dup = -1;
          for (var i = 0; i < list.length; i++) if (list[i].id === p.id) { dup = i; break; }
          if (dup >= 0) list[dup] = p; else list.push(p);
        });
        write(list);
        renderList();
        toastLocal('导入 ' + arr.length + ' 个');
      } catch (e) { alert('JSON 读不了：' + e.message); }
    };
    wrap.querySelector('#mX').onclick = function () { wrap.remove(); };
  }
  $('btnExportAll').addEventListener('click', function () {
    modalText('全部扩展（复制走备用）', JSON.stringify(read(), null, 2));
  });
  $('btnImport').addEventListener('click', function () {
    modalText('粘贴扩展 JSON', '');
  });

  /* ---------------- 小提示 ---------------- (---------------- tips ----------------) */
  function toastLocal(m) {
    var d = document.createElement('div');
    d.textContent = m;
    d.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:rgba(18,24,34,.96);' +
      'color:var(--fg,#e8ecf5);padding:8px 14px;border-radius:9px;font:12px system-ui;border:1px solid rgba(255,255,255,.12);z-index:200';
    document.body.appendChild(d);
    setTimeout(function () { d.remove(); }, 1600);
  }

  /* ---------------- Tabs ---------------- */
  Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) {
    b.addEventListener('click', function () { setMode(b.getAttribute('data-mode')); });
  });

  /* ---------------- 兜底：别让异常把编辑器搞白 ---------------- (---------------- safety: an exception must never blank the editor ----------------) */
  window.addEventListener('error', function (e) {
    try { console.log('[devstudio] ' + (e.message || '')); } catch (x) { }
  });

  renderList();

  /* 代码页挂语法高亮 / 补全 / 报错（这里写的是 JS 函数体） (Attach highlight, completion and error strip to the code box) */
  if (window.CodeEdit) {
    try {
      window.__devCe = CodeEdit.attach(document.getElementById('code'), {
        lang: 'js',
        errHost: document.getElementById('codeBox')
      });
    } catch (e) { }
  }
})();