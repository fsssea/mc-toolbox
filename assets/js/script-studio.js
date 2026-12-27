(function () {
  'use strict';

  var VERSION = '1.2.9.7-beta3';
  function t(x) { return window.MCBE_T ? window.MCBE_T(x) : x; }
  var BRIDGE = window.MCStudio || {};
  var GRAPH_KEY = 'mctoolbox.studio.graph.v2';
  var CODE_KEY = 'mctoolbox.studio.code.v2';
  var LS_LANG = 'mctoolbox.studio.lang';

  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function toast(msg) {
    try { if (BRIDGE.toast) return BRIDGE.toast(String(msg)); } catch (e) { }
    try { console.log('[脚本工坊]', msg); } catch (e) { }
  }
  function bridgeName() { try { return BRIDGE.getName ? BRIDGE.getName() : ''; } catch (e) { return ''; } }
  function bridgeKind() { try { return BRIDGE.getKind ? BRIDGE.getKind() : ''; } catch (e) { return ''; } }
  function bridgeList() { try { return BRIDGE.list ? BRIDGE.list() : []; } catch (e) { return []; } }

  var DEFS = {
    start: { title: '开始', color: '#42b883', desc: '脚本入口', fields: [], ins: [], outs: [{ id: 'out', kind: 'exec' }] },
    log: { title: '打印文本', color: '#5b8def', desc: '输出到运行日志', fields: [{ k: 'text', label: '文本（支持 ${变量}', type: 'text', def: '你好，MC工具箱' }], ins: [{ id: 'in', kind: 'exec' }], outs: [{ id: 'out', kind: 'exec' }] },
    toast: { title: '弹提示', color: '#e0a84f', desc: '显示一条轻提示', fields: [{ k: 'text', label: '文本', type: 'text', def: '操作完成' }], ins: [{ id: 'in', kind: 'exec' }], outs: [{ id: 'out', kind: 'exec' }] },
    setvar: { title: '设置变量', color: '#a97bf0', desc: '把值保存到 vars', fields: [{ k: 'name', label: '变量名', type: 'text', def: 'count' }, { k: 'value', label: '值（表达式，如 1+2）', type: 'expr', def: '1' }], ins: [{ id: 'in', kind: 'exec' }], outs: [{ id: 'out', kind: 'exec' }] },
    if: { title: '如果', color: '#e06c75', desc: '条件分支', fields: [{ k: 'cond', label: '条件（如 vars.count > 3）', type: 'expr', def: 'true' }], ins: [{ id: 'in', kind: 'exec' }], outs: [{ id: 'yes', kind: 'exec', label: '是' }, { id: 'no', kind: 'exec', label: '否' }] },
    repeat: { title: '循环', color: '#56b6c2', desc: '重复执行 N 次', fields: [{ k: 'times', label: '次数（表达式）', type: 'expr', def: '3' }], ins: [{ id: 'in', kind: 'exec' }], outs: [{ id: 'body', kind: 'exec', label: '循环体' }, { id: 'done', kind: 'exec', label: '结束' }] },
    readfile: { title: '读取文件', color: '#7fb77e', desc: '把文本读入变量', fields: [{ k: 'path', label: '压缩包内路径', type: 'text', def: 'manifest.json' }, { k: 'name', label: '保存到变量', type: 'text', def: 'text' }], ins: [{ id: 'in', kind: 'exec' }], outs: [{ id: 'out', kind: 'exec' }] },
    writefile: { title: '写入文件', color: '#c98a5b', desc: '写入压缩包内文本', fields: [{ k: 'path', label: '压缩包内路径', type: 'text', def: 'note.txt' }, { k: 'value', label: '内容（表达式）', type: 'expr', def: '"hello"' }], ins: [{ id: 'in', kind: 'exec' }], outs: [{ id: 'out', kind: 'exec' }] },
    end: { title: '结束', color: '#8b93a1', desc: '脚本结束', fields: [], ins: [{ id: 'in', kind: 'exec' }], outs: [] }
  };

  var graph = { nodes: [], wires: [], seq: 1 };
  var view = {
    tab: 'visual', lang: 'js', pyReady: false, pyLoading: false,
    nodes: {}, modal: null, world: null, svg: null, canvas: null, tempPath: null,
    drag: null, wireStart: null, raf: 0
  };
  var codeStore = { js: '', lua: '', python: '' };
  var luaState = null;

  var DEFAULT_JS = [
    "// General programming · JavaScript",
    "// Can read and write the currently open archive; mc.read returns text.",
    "mc.log('你好，MC工具箱 ' + mc.version);",
    "mc.log('当前压缩包：' + (mc.name() || '未打开'));",
    "var files = mc.list();",
    "mc.log('文件数：' + files.length);",
    "for (var i = 0; i < Math.min(files.length, 5); i++) mc.log('  ' + files[i]);"
  ].join('\n');

  var DEFAULT_LUA = [
    "-- 普通编程 · Lua",
    "mc.log('你好，MC工具箱 ' .. mc.version)",
    "mc.log('当前压缩包：' .. (mc.name() == '' and '未打开' or mc.name()))",
    "local files = mc.list()",
    "mc.log('文件数：' .. #files)",
    "for i = 1, math.min(#files, 5) do",
    "  mc.log('  ' .. files[i])",
    "end"
  ].join('\n');

  var DEFAULT_PY = [
    "# 普通编程 · Python 3.12（内置解释器，无需外部安装）",
    "import sys",
    "mc.log('你好，MC工具箱 ' + mc.version)",
    "mc.log('Python ' + sys.version.split()[0])",
    "mc.log('当前压缩包：' + (mc.name() or '未打开'))",
    "files = list(mc.list())",
    "print('文件数：%d' % len(files))",
    "for p in files[:5]:",
    "    print('  ' + p)"
  ].join('\n');

  /* ---------------- 工具 ---------------- (---------------- tools ----------------) */
  function nowStamp() {
    var d = new Date();
    function z(n) { return n < 10 ? '0' + n : String(n); }
    return z(d.getHours()) + ':' + z(d.getMinutes()) + ':' + z(d.getSeconds());
  }
  function currentConsole() {
    return view.tab === 'visual' ? $('#msVisConsole') : $('#msCodeConsole');
  }
  function clearConsole() {
    var c = currentConsole();
    if (c) c.textContent = '';
  }
  function consolePrint(text, cls) {
    var c = currentConsole();
    if (!c) return;
    var line = document.createElement('div');
    if (cls) line.className = cls;
    line.textContent = '[' + nowStamp() + '] ' + String(text == null ? '' : text);
    c.appendChild(line);
    c.scrollTop = c.scrollHeight;
  }
  function consoleSys(text) { consolePrint(text, 'sys'); }
  function consoleErr(text) { consolePrint(text, 'err'); }
  function consoleNotice(text) { consoleSys(text); }

  /* ---------------- 图数据 ---------------- (---------------- graph data ----------------) */
  function newGraph() {
    graph = { nodes: [], wires: [], seq: 3 };
    var a = { id: 'n1', type: 'start', x: 40, y: 70, fields: {} };
    var b = { id: 'n2', type: 'log', x: 300, y: 70, fields: { text: '你好，MC工具箱 1.2.9' } };
    graph.nodes.push(a, b);
    graph.wires.push({ from: { node: 'n1', port: 'out' }, to: { node: 'n2', port: 'in' } });
  }
  function loadGraph() {
    try {
      var raw = localStorage.getItem(GRAPH_KEY);
      if (!raw) return false;
      var g = JSON.parse(raw);
      if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.wires)) return false;
      graph = { nodes: [], wires: [], seq: Number(g.seq) || 1 };
      g.nodes.forEach(function (n) {
        if (!DEFS[n.type]) return;
        graph.nodes.push({
          id: String(n.id), type: n.type,
          x: Number(n.x) || 0, y: Number(n.y) || 0,
          fields: n.fields && typeof n.fields === 'object' ? n.fields : {}
        });
      });
      g.wires.forEach(function (w) {
        if (!w || !w.from || !w.to) return;
        if (!graph.nodes.some(function (n) { return n.id === w.from.node; })) return;
        if (!graph.nodes.some(function (n) { return n.id === w.to.node; })) return;
        graph.wires.push({ from: { node: w.from.node, port: String(w.from.port || 'out') }, to: { node: w.to.node, port: String(w.to.port || 'in') } });
      });
      var max = 1;
      graph.nodes.forEach(function (n) { var m = /n(\d+)/.exec(n.id); if (m) max = Math.max(max, Number(m[1])); });
      graph.seq = Math.max(Number(g.seq) || 1, max + 1);
      return graph.nodes.length > 0;
    } catch (e) { return false; }
  }
  function saveGraph() {
    try {
      localStorage.setItem(GRAPH_KEY, JSON.stringify({ nodes: graph.nodes, wires: graph.wires, seq: graph.seq }));
    } catch (e) { }
  }
  function nodeById(id) {
    for (var i = 0; i < graph.nodes.length; i++) if (graph.nodes[i].id === id) return graph.nodes[i];
    return null;
  }
  function nextOf(id, port) {
    for (var i = 0; i < graph.wires.length; i++) {
      var w = graph.wires[i];
      if (w.from.node === id && w.from.port === port) return w.to.node;
    }
    return null;
  }
  function wireExists(toNode, toPort) {
    return graph.wires.some(function (w) { return w.to.node === toNode && w.to.port === toPort; });
  }

  /* ---------------- 可视化渲染 ---------------- (---------------- visual rendering ----------------) */
  function nodeEl(n) { return view.nodes[n.id]; }

  function addNode(type, x, y) {
    if (!DEFS[type]) return;
    var n = { id: 'n' + (graph.seq++), type: type, x: Math.max(0, x || 0), y: Math.max(0, y || 0), fields: {} };
    DEFS[type].fields.forEach(function (f) { n.fields[f.k] = f.def || ''; });
    graph.nodes.push(n);
    renderNode(n);
    saveGraph();
    refreshWires();
    return n;
  }

  function renderNode(n) {
    var d = DEFS[n.type];
    var el = document.createElement('div');
    el.className = 'ms-node';
    el.style.left = n.x + 'px';
    el.style.top = n.y + 'px';
    el.dataset.node = n.id;
    el.innerHTML = '<div class="ms-node-head"><span class="dot" style="background:' + d.color + '"></span>' +
      '<span>' + esc(d.title) + '</span><button class="del" title="删除">×</button></div>' +
      '<div class="ms-node-body"></div>';
    var body = $('.ms-node-body', el);
    d.fields.forEach(function (f) {
      var lab = document.createElement('label');
      lab.textContent = f.label;
      body.appendChild(lab);
      var inp;
      if (f.type === 'text' && f.k === 'text') {
        inp = document.createElement('textarea');
        inp.rows = 2;
      } else {
        inp = document.createElement('input');
        inp.type = 'text';
      }
      inp.value = n.fields[f.k] == null ? (f.def || '') : n.fields[f.k];
      inp.spellcheck = false;
      inp.dataset.field = f.k;
      inp.addEventListener('input', function () {
        n.fields[f.k] = inp.value;
        saveGraph();
      });
      body.appendChild(inp);
    });
    if (!d.fields.length) {
      var hint = document.createElement('div');
      hint.className = 'ms-tip';
      hint.textContent = d.desc;
      body.appendChild(hint);
    }
    d.ins.forEach(function (p, i) {
      var pe = document.createElement('span');
      pe.className = 'ms-port in ' + (p.kind === 'exec' ? 'exec' : '');
      pe.dataset.node = n.id; pe.dataset.port = p.id; pe.dataset.dir = 'in';
      pe.style.top = (46 + i * 24) + 'px';
      el.appendChild(pe);
    });
    d.outs.forEach(function (p, i) {
      var pe = document.createElement('span');
      pe.className = 'ms-port out ' + (p.kind === 'exec' ? 'exec' : '');
      pe.dataset.node = n.id; pe.dataset.port = p.id; pe.dataset.dir = 'out';
      pe.style.top = (46 + i * 24) + 'px';
      el.appendChild(pe);
      if (p.label) {
        var tag = document.createElement('span');
        tag.className = 'ms-port-tag';
        tag.textContent = p.label;
        tag.style.left = '100%';
        tag.style.top = (46 + i * 24 - 6) + 'px';
        el.appendChild(tag);
      }
    });
    $('.del', el).addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    $('.del', el).addEventListener('click', function (e) {
      e.stopPropagation();
      graph.nodes = graph.nodes.filter(function (x) { return x.id !== n.id; });
      graph.wires = graph.wires.filter(function (w) { return w.from.node !== n.id && w.to.node !== n.id; });
      if (view.nodes[n.id]) view.nodes[n.id].remove();
      delete view.nodes[n.id];
      saveGraph(); refreshWires();
    });
    el.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button,input,textarea')) return;
      graph.nodes.forEach(function (x) { if (view.nodes[x.id]) view.nodes[x.id].classList.remove('sel'); });
      el.classList.add('sel');
      startDrag(n, e);
    });
    d.outs.forEach(function (p) {
      var pe = $('.ms-port[data-port="' + p.id + '"][data-dir="out"]', el);
      if (!pe) return;
      pe.addEventListener('pointerdown', function (e) {
        e.stopPropagation(); e.preventDefault();
        startTempWire(n.id, p.id, e);
      });
    });
    d.ins.forEach(function (p) {
      var pe = $('.ms-port[data-port="' + p.id + '"][data-dir="in"]', el);
      if (!pe) return;
      pe.addEventListener('pointerup', function (e) {
        e.stopPropagation();
        finishTempWire(n.id, p.id, e);
      });
    });
    view.nodes[n.id] = el;
    if (view.world) view.world.appendChild(el);
    return el;
  }

  function renderGraph() {
    if (!view.world) return;
    view.world.querySelectorAll('.ms-node').forEach(function (x) { x.remove(); });
    view.nodes = {};
    graph.nodes.forEach(renderNode);
    refreshWires();
  }

  function portPos(nodeId, port, dir) {
    var n = nodeEl(nodeId);
    if (!n) return null;
    var p = n.querySelector('.ms-port[data-port="' + port + '"][data-dir="' + dir + '"]');
    if (!p) return null;
    var r = p.getBoundingClientRect();
    var w = view.world.getBoundingClientRect();
    return { x: r.left - w.left + r.width / 2, y: r.top - w.top + r.height / 2 };
  }

  function refreshWires() {
    if (!view.svg) return;
    while (view.svg.firstChild) view.svg.removeChild(view.svg.firstChild);
    graph.wires.forEach(function (w) {
      var a = portPos(w.from.node, w.from.port, 'out');
      var b = portPos(w.to.node, w.to.port, 'in');
      if (!a || !b) return;
      var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', wirePath(a.x, a.y, b.x, b.y));
      view.svg.appendChild(p);
    });
    if (view.tempPath && view.tempPath.parentNode) view.svg.appendChild(view.tempPath);
  }
  function wirePath(x1, y1, x2, y2) {
    var dx = Math.max(50, Math.abs(x2 - x1) * 0.5);
    return 'M ' + x1 + ' ' + y1 + ' C ' + (x1 + dx) + ' ' + y1 + ', ' + (x2 - dx) + ' ' + y2 + ', ' + x2 + ' ' + y2;
  }

  function startDrag(n, e) {
    var el = nodeEl(n);
    if (!el) return;
    var r = el.getBoundingClientRect();
    view.drag = { n: n, dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false };
    try { el.setPointerCapture(e.pointerId); } catch (err) { }
    document.addEventListener('pointermove', onDragMove);
    document.addEventListener('pointerup', onDragEnd, { once: true });
  }
  function onDragMove(e) {
    if (!view.drag) return;
    var d = view.drag, el = nodeEl(d.n), w = view.world.getBoundingClientRect();
    d.n.x = Math.max(0, e.clientX - w.left - d.dx);
    d.n.y = Math.max(0, e.clientY - w.top - d.dy);
    el.style.left = d.n.x + 'px';
    el.style.top = d.n.y + 'px';
    d.moved = true;
    refreshWires();
  }
  function onDragEnd() {
    document.removeEventListener('pointermove', onDragMove);
    if (view.drag && view.drag.moved) saveGraph();
    view.drag = null;
  }

  function startTempWire(nodeId, port, e) {
    if (!view.svg) return;
    view.wireStart = { node: nodeId, port: port };
    view.tempPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    view.tempPath.setAttribute('class', 'temp');
    var a = portPos(nodeId, port, 'out');
    if (a) view.tempPath.setAttribute('d', wirePath(a.x, a.y, a.x, a.y));
    view.svg.appendChild(view.tempPath);
    document.addEventListener('pointermove', onTempMove);
    document.addEventListener('pointerup', onTempUp, { once: true });
  }
  function onTempMove(e) {
    if (!view.tempPath) return;
    var a = portPos(view.wireStart.node, view.wireStart.port, 'out');
    var w = view.world.getBoundingClientRect();
    if (!a) return;
    view.tempPath.setAttribute('d', wirePath(a.x, a.y, e.clientX - w.left, e.clientY - w.top));
  }
  function onTempUp(e) {
    document.removeEventListener('pointermove', onTempMove);
    if (view.tempPath && view.tempPath.parentNode) view.tempPath.parentNode.removeChild(view.tempPath);
    view.tempPath = null;
    view.wireStart = null;
  }
  function finishTempWire(toNode, toPort, e) {
    if (!view.wireStart) return;
    if (view.wireStart.node === toNode) return;
    var from = view.wireStart;
    graph.wires = graph.wires.filter(function (w) { return !(w.to.node === toNode && w.to.port === toPort); });
    graph.wires.push({ from: { node: from.node, port: from.port }, to: { node: toNode, port: toPort } });
    view.wireStart = null;
    saveGraph(); refreshWires();
  }

  /* ---------------- 编译 ---------------- (---------------- compile ----------------) */
  function jsText(s) {
    s = String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/`/g, '\\`');
    s = s.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, function (m, name) { return '${vars["' + name + '"]}'; });
    return '`' + s + '`';
  }
  function luaText(s) {
    var parts = String(s == null ? '' : s).split(/(\$\{[A-Za-z_][A-Za-z0-9_]*\})/g);
    if (parts.length === 1) return JSON.stringify(String(s == null ? '' : s));
    return parts.map(function (p) {
      var m = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(p);
      return m ? ('tostring(vars.' + m[1] + ')') : JSON.stringify(p);
    }).join(' .. ') || '""';
  }
  function ind(depth) { return new Array(depth + 1).join('  '); }

  function compile(lang) {
    var start = graph.nodes.filter(function (n) { return n.type === 'start'; })[0];
    if (!start) return lang === 'lua' ? '-- missing the "start" node' : '// missing the "start" node';
    var out = [];
    if (lang === 'lua') { out.push('-- generated by Script Studio visual programming'); out.push('local vars = {}'); }
    else { out.push('// generated by Script Studio visual programming'); out.push('var vars = {};'); }
    compileExec(start.id, 0, {}, lang, out);
    return out.join('\n');
  }

  function compileExec(id, depth, seen, lang, out) {
    if (!id || seen[id]) return;
    seen[id] = true;
    var n = nodeById(id);
    if (!n) return;
    var d = DEFS[n.type], f = n.fields || {}, pad = ind(depth);
    if (n.type === 'end') return;

    if (n.type === 'start') {
      var next = nextOf(id, 'out');
      if (next) compileExec(next, depth, seen, lang, out);
      return;
    }
    if (n.type === 'log') {
      out.push(pad + 'mc.log(' + (lang === 'lua' ? luaText(f.text) : jsText(f.text)) + ');');
    } else if (n.type === 'toast') {
      out.push(pad + 'mc.toast(' + (lang === 'lua' ? luaText(f.text) : jsText(f.text)) + ');');
    } else if (n.type === 'setvar') {
      var vn = String(f.name || 'x').replace(/[^A-Za-z0-9_]/g, '_') || 'x';
      out.push(pad + (lang === 'lua' ? ('vars.' + vn + ' = ' + (f.value || 'nil') + ';') : ('vars["' + vn + '"] = (' + (f.value || 'undefined') + ');')));
      var n1 = nextOf(id, 'out'); if (n1) compileExec(n1, depth, seen, lang, out);
      return;
    } else if (n.type === 'readfile') {
      var rn = String(f.name || 'text').replace(/[^A-Za-z0-9_]/g, '_') || 'text';
      out.push(pad + (lang === 'lua'
        ? ('vars.' + rn + ' = mc.read(' + luaText(f.path) + ');')
        : ('vars["' + rn + '"] = mc.read(' + jsText(f.path) + ');')));
      var n2 = nextOf(id, 'out'); if (n2) compileExec(n2, depth, seen, lang, out);
      return;
    } else if (n.type === 'writefile') {
      out.push(pad + 'mc.write(' + (lang === 'lua' ? luaText(f.path) : jsText(f.path)) + ', ' + (f.value || '""') + ');');
    } else if (n.type === 'if') {
      var cond = f.cond || 'false';
      out.push(pad + (lang === 'lua' ? ('if ' + cond + ' then') : ('if (' + cond + ') {')));
      var yes = nextOf(id, 'yes');
      if (yes) compileExec(yes, depth + 1, seen, lang, out);
      out.push(pad + (lang === 'lua' ? 'else' : '} else {'));
      var no = nextOf(id, 'no');
      if (no) compileExec(no, depth + 1, seen, lang, out);
      out.push(pad + (lang === 'lua' ? 'end' : '}'));
      return;
    } else if (n.type === 'repeat') {
      var idx = '__i' + String(depth) + '_' + String(graph.nodes.indexOf(n));
      var times = f.times || '0';
      if (lang === 'lua') {
        out.push(pad + 'for ' + idx + ' = 1, math.floor(' + times + ') do');
      } else {
        out.push(pad + 'for (var ' + idx + ' = 0; ' + idx + ' < (' + times + '); ' + idx + '++) {');
      }
      var body = nextOf(id, 'body');
      if (body) compileExec(body, depth + 1, seen, lang, out);
      out.push(pad + (lang === 'lua' ? 'end' : '}'));
      var done = nextOf(id, 'done');
      if (done) compileExec(done, depth, seen, lang, out);
      return;
    }
    var nx = nextOf(id, 'out');
    if (nx) compileExec(nx, depth, seen, lang, out);
  }

  /* ---------------- 运行时 ---------------- (---------------- runtime ----------------) */
  function makeMc() {
    return {
      version: VERSION,
      name: function () { return bridgeName(); },
      kind: function () { return bridgeKind(); },
      list: function () { return bridgeList(); },
      read: function (p) { if (!BRIDGE.readText) throw new Error('未连接主程序'); return BRIDGE.readText(String(p)); },
      readBase64: function (p) {
        var u8 = BRIDGE.readBytes(String(p));
        var s = '';
        for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
        return btoa(s);
      },
      write: function (p, t) { if (!BRIDGE.writeText) throw new Error('未连接主程序'); return BRIDGE.writeText(String(p), String(t)); },
      exists: function (p) { return !!(BRIDGE.exists && BRIDGE.exists(String(p))); },
      remove: function (p) { return !!(BRIDGE.remove && BRIDGE.remove(String(p))); },
      log: function () {
        var parts = [];
        for (var i = 0; i < arguments.length; i++) {
          var a = arguments[i];
          parts.push(typeof a === 'string' ? a : safeJson(a));
        }
        consolePrint(parts.join(' '));
      },
      toast: function (m) { toast(m); },
      _out: function (s) { consolePrint(String(s).replace(/\n$/, '')); }
    };
  }
  function safeJson(v) {
    try { return JSON.stringify(v); } catch (e) { return String(v); }
  }

  function runJs(code, mc) {
    var vars = {};
    var fn = new Function('mc', 'vars', '"use strict";\n' + code + '\n//# sourceURL=mctoolbox-studio.js');
    fn(mc, vars);
    return vars;
  }

  function runLua(code, mc) {
    var F = window.fengari;
    if (!F) throw new Error('Lua 引擎未加载（js/ext/fengari-web.js）');
    var lua = F.lua, lauxlib = F.lauxlib, lualib = F.lualib, S = F.to_luastring;
    var L = lauxlib.luaL_newstate();
    lualib.luaL_openlibs(L);
    var deadline = Date.now() + 5000;
    function setFn(tbl, name, fn) {
      lua.lua_pushcfunction(L, fn);
      lua.lua_setfield(L, tbl, S(name));
    }
    function pushStr(s) { lua.lua_pushstring(L, S(String(s))); }
    function arg(i) { var v = lua.lua_tojsstring(L, i); return v == null ? '' : v; }
    lua.lua_newtable(L);
    var mct = lua.lua_gettop(L);
    lua.lua_pushstring(L, S(VERSION)); lua.lua_setfield(L, mct, S('version'));
    setFn(mct, 'name', function () { pushStr(bridgeName()); return 1; });
    setFn(mct, 'log', function () {
      var parts = [];
      for (var i = 1; i <= lua.lua_gettop(L); i++) parts.push(arg(i));
      consolePrint(parts.join(' '));
      return 0;
    });
    setFn(mct, 'toast', function () { toast(arg(1)); return 0; });
    setFn(mct, 'read', function () {
      try { pushStr(BRIDGE.readText(arg(1))); return 1; }
      catch (e) { return lauxlib.luaL_error(L, S(String(e.message || e))); }
    });
    setFn(mct, 'write', function () {
      try { lua.lua_pushboolean(L, BRIDGE.writeText(arg(1), arg(2))); return 1; }
      catch (e) { return lauxlib.luaL_error(L, S(String(e.message || e))); }
    });
    setFn(mct, 'list', function () {
      var arr = bridgeList();
      lua.lua_newtable(L);
      for (var i = 0; i < arr.length; i++) { pushStr(arr[i]); lua.lua_rawseti(L, -2, i + 1); }
      return 1;
    });
    lua.lua_setglobal(L, S('mc'));
    lua.lua_newtable(L); lua.lua_setglobal(L, S('vars'));

    lua.lua_sethook(L, function (Lh) {
      if (Date.now() > deadline) return lauxlib.luaL_error(Lh, S('脚本执行超时（超过 5 秒）'));
      return 0;
    }, lua.LUA_MASKCOUNT, 300);

    var buf = S(code);
    var st = lauxlib.luaL_loadbuffer(L, buf, buf.length, S('@studio.lua'));
    if (st !== 0) {
      var syn = lua.lua_tojsstring(L, -1);
      lua.lua_close(L);
      throw new Error('Lua 语法错误：' + syn);
    }
    var r = lua.lua_pcall(L, 0, 0, 0);
    if (r !== 0) {
      var msg = lua.lua_tojsstring(L, -1);
      lua.lua_close(L);
      throw new Error('Lua 运行错误：' + msg);
    }
    lua.lua_close(L);
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('加载失败：' + src)); };
      document.head.appendChild(s);
    });
  }
  function ensurePython() {
    if (view.pyReady) return Promise.resolve();
    if (view.pyLoading) return view.pyPromise;
    view.pyLoading = true;
    consoleSys('正在加载内置 Python 解释器（首次约 5MB，之后无需外部环境）…');
    view.pyPromise = loadScript('js/ext/brython/brython.js')
      .then(function () { return loadScript('js/ext/brython/brython_stdlib.js'); })
      .then(function () {
        if (typeof window.brython !== 'function') throw new Error('Python 运行时初始化失败');
        try { window.brython({ debug: 0 }); } catch (e) { console.warn('[studio] brython init', e); }
        return new Promise(function (r) { setTimeout(r, 250); });
      })
      .then(function () {
        view.pyReady = true;
        view.pyLoading = false;
        consoleSys('Python 3.12 内置解释器已就绪（Brython，无需导入外部解释器）。');
      })
      .catch(function (e) {
        view.pyLoading = false;
        throw e;
      });
    return view.pyPromise;
  }

  function runPython(code, mc) {
    if (!view.pyReady) throw new Error('Python 解释器尚未就绪');
    window.mc = mc;
    var preamble = [
      '# -*- coding: utf-8 -*-',
      'import sys',
      'from browser import window',
      'mc = window.mc',
      'class _MSOut:',
      '    def write(self, s):',
      '        if s:',
      '            mc._out(str(s))',
      '    def flush(self):',
      '        pass',
      'sys.stdout = _MSOut()',
      'sys.stderr = _MSOut()',
      ''
    ].join('\n');
    try {
      window.__BRYTHON__.runPythonSource(preamble + '\n' + code, { __name__: '__main__' });
    } catch (e) {
      throw new Error(String(e && e.message ? e.message : e));
    }
  }

  function runCode(lang, code, source) {
    var mc = makeMc();
    consoleSys(t('运行') + ' ' + ({ js: 'JavaScript', lua: 'Lua', python: 'Python' }[lang] || lang) + ' · ' + source);
    try {
      if (lang === 'js') runJs(code, mc);
      else if (lang === 'lua') runLua(code, mc);
      else if (lang === 'python') {
        if (!view.pyReady) {
          ensurePython().then(function () {
            try { runPython(code, mc); }
            catch (err) { consoleErr(err.message || String(err)); }
          }).catch(function (err) { consoleErr(err.message || String(err)); });
          return;
        }
        runPython(code, mc);
      }
      consoleSys(t('执行完成。'));
    } catch (e) {
      consoleErr((e && e.message) ? e.message : String(e));
    }
  }

  /* ---------------- 界面 ---------------- (---------------- UI ----------------) */
  function buildShell() {
    var root = document.createElement('div');
    root.className = 'ms-root';
    root.id = 'msRoot';
    root.innerHTML = '<div class="ms-shell" role="dialog" aria-label="脚本工坊">' +
      '<div class="ms-head">' +
        '<div class="ms-title">' + '脚本工坊' + ' <small>' + '1.2.9.7-beta3 · 内测 · 可视化 + 内置 Python' + '</small></div>' +
        '<div class="ms-tabs">' +
          '<button class="ms-tab on" data-tab="visual">可视化编程</button>' +
          '<button class="ms-tab" data-tab="code">普通编程</button>' +
        '</div>' +
        '<button class="ms-close ghost">关闭</button>' +
      '</div>' +
      '<div class="ms-body">' +
        '<div class="ms-visual" data-pane="visual">' +
          '<div class="ms-visual-main">' +
          '<div class="ms-palette"><h4>添加节点</h4></div>' +
          '<div class="ms-vis-col" style="flex:1;display:flex;flex-direction:column;min-width:0;min-height:0">' +
            '<div class="ms-vis-toolbar">' +
              '<select id="msVisLang"><option value="js">JavaScript</option><option value="lua">Lua</option></select>' +
              '<button id="msVisRun" class="primary">运行</button>' +
              '<button id="msVisGen">生成到代码页</button>' +
              '<button id="msVisSave">保存脚本</button>' +
              '<button id="msVisClear" class="danger">清空</button>' +
            '</div>' +
            '<div class="ms-hint">' + '拖动节点标题移动 · 从右侧圆点/菱形拖到左侧端口连线 · 变量在表达式中用 <b>vars.name</b> 访问' + '</div>' +
            '<div class="ms-canvas" id="msCanvas"><div class="ms-world" id="msWorld"><svg class="ms-wires" id="msWires"></svg></div></div>' +
          '</div>' +
          '</div>' +
          '<div class="ms-console" id="msVisConsole"></div>' +
        '</div>' +
        '<div class="ms-code" data-pane="code" style="display:none">' +
          '<div class="ms-code-toolbar">' +
            '<select id="msCodeLang"><option value="python">' + 'Python（内置）' + '</option><option value="js">JavaScript</option><option value="lua">Lua</option></select>' +
            '<button id="msCodeRun" class="primary">运行</button>' +
            '<button id="msCodeSave">保存脚本</button>' +
            '<button id="msCodeCopy">复制</button>' +
            '<span class="spacer"></span>' +
            '<span class="ms-tip" id="msCodeTip">Python 3.12 已内置，无需外部解释器</span>' +
          '</div>' +
          '<div class="ms-editor-wrap"><div class="ms-gutter" id="msGutter">1</div><textarea class="ms-codearea" id="msCodeArea" spellcheck="false"></textarea></div>' +
          '<div class="ms-console" id="msCodeConsole"></div>' +
          '<div class="ms-status" id="msCodeStatus"></div>' +
        '</div>' +
      '</div>' +
    '</div>';
    document.body.appendChild(root);
    var ls=document.getElementById('langSel'); if(ls) ls.addEventListener('change',function(){setTimeout(updateStatus,80)});

    view.modal = root;
    view.world = $('#msWorld', root);
    view.canvas = document.getElementById('msCanvas');
    view.svg = $('#msWires', root);
    try {
      var savedLang = localStorage.getItem(LS_LANG);
      if (savedLang && /^(js|lua|python)$/.test(savedLang)) $('#msCodeLang', root).value = savedLang;
    } catch (e) { }

    Object.keys(DEFS).forEach(function (type) {
      if (type === 'start' || type === 'end') return;
      var b = document.createElement('button');
      b.className = 'ms-block';
      b.innerHTML = esc(DEFS[type].title) + '<span>' + esc(DEFS[type].desc) + '</span>';
      b.addEventListener('click', function () {
        var cv = document.getElementById('msCanvas');
        var x = 16, y = 16;
        if (cv) {
          var vw = Math.max(cv.clientWidth, 220);
          var vh = Math.max(cv.clientHeight, 220);
          x = cv.scrollLeft + Math.max(12, vw / 2 - 95) + (Math.random() * 40 - 20);
          y = cv.scrollTop + Math.max(20, Math.min(vh * 0.22, vh - 150)) + (Math.random() * 40 - 20);
        } else {
          x = 240 + (Math.random() * 40 - 20);
          y = 90 + (Math.random() * 40 - 20);
        }
        x = Math.max(12, Math.min(x, 1400));
        y = Math.max(12, Math.min(y, 860));
        addNode(type, x, y);
        if (view.canvas) view.canvas.scrollLeft = Math.max(0, x - 60);
        consoleNotice('已添加节点「' + DEFS[type].title + '」，双击节点可编辑内容。');
      });
      $('.ms-palette', root).appendChild(b);
    });

    $('.ms-close', root).addEventListener('click', close);
    root.addEventListener('pointerdown', function (e) { if (e.target === root) close(); });
    Array.prototype.forEach.call(root.querySelectorAll('.ms-tab'), function (t) {
      t.addEventListener('click', function () { switchTab(t.dataset.tab); });
    });

    $('#msVisLang', root).value = 'js';
    $('#msVisRun', root).addEventListener('click', function () {
      var lang = $('#msVisLang').value;
      var code = compile(lang);
      if (/缺少/.test(code)) { consoleErr(code); return; }
      runCode(lang, code, '可视化生成');
    });
    $('#msVisGen', root).addEventListener('click', function () {
      var lang = $('#msVisLang').value;
      var code = compile(lang);
      codeStore[lang] = code;
      saveCode();
      switchTab('code');
      $('#msCodeLang').value = lang;
      loadCodeLang(lang);
      consoleSys('已把可视化脚本生成到普通编程页。');
    });
    $('#msVisSave', root).addEventListener('click', function () {
      var lang = $('#msVisLang').value;
      saveText('visual.' + (lang === 'lua' ? 'lua' : 'js'), compile(lang));
    });
    $('#msVisClear', root).addEventListener('click', function () {
      if (!window.confirm('清空当前画布？此操作不可撤销。')) return;
      newGraph(); renderGraph(); saveGraph();
      consoleSys('画布已清空。');
    });

    /* 代码页挂上语法高亮 / 补全 / 报错，语言跟着下拉走 (Attach highlight, completion and error strip; language follows the dropdown) */
    if (window.CodeEdit) {
      var cePane = root.querySelector('.ms-code');
      view.ce = CodeEdit.attach($('#msCodeArea'), {
        lang: ($('#msCodeLang', root).value || 'js'),
        errHost: cePane,
        gutter: false /* 这一页本来就有自己的行号栏，别叠两条 (This page already ships its own gutter) */
      });
      /* 报错条放在代码区下面、控制台上面 (Put the error strip under the editor and above the console) */
      if (view.ce && view.ce.err) {
        var consoleEl = cePane.querySelector('.ms-console');
        if (consoleEl) cePane.insertBefore(view.ce.err, consoleEl);
      }
    }

    $('#msCodeLang', root).addEventListener('change', function () {
      loadCodeLang(this.value);
      if (view.ce) { view.ce.setLang(this.value); view.ce.check(); }
    });
    $('#msCodeRun', root).addEventListener('click', function () {
      var lang = $('#msCodeLang').value;
      codeStore[lang] = $('#msCodeArea').value;
      saveCode();
      runCode(lang, codeStore[lang], '普通编程');
    });
    $('#msCodeSave', root).addEventListener('click', function () {
      var lang = $('#msCodeLang').value;
      var ext = { js: 'js', lua: 'lua', python: 'py' }[lang] || 'txt';
      saveText('script-' + lang + '.' + ext, $('#msCodeArea').value);
    });
    $('#msCodeCopy', root).addEventListener('click', function () {
      copyText($('#msCodeArea').value);
    });
    $('#msCodeArea', root).addEventListener('input', function () {
      var lang = $('#msCodeLang').value;
      codeStore[lang] = this.value;
      saveCode();
      updateGutter();
      updateStatus();
    });
    $('#msCodeArea', root).addEventListener('scroll', function () {
      $('#msGutter').scrollTop = this.scrollTop;
    });
    $('#msCodeArea', root).addEventListener('keydown', function (e) {
      if (e.key === 'Tab') {
        e.preventDefault();
        var s = this.selectionStart, t = this.selectionEnd;
        this.value = this.value.slice(0, s) + '  ' + this.value.slice(t);
        this.selectionStart = this.selectionEnd = s + 2;
        this.dispatchEvent(new Event('input'));
      }
    });

    // 点击画布空白取消选择 (Click empty canvas to clear the selection)
    $('#msCanvas', root).addEventListener('pointerdown', function (e) {
      if (e.target.id === 'msCanvas' || e.target.id === 'msWorld' || e.target.id === 'msWires' || e.target.tagName === 'svg') {
        graph.nodes.forEach(function (x) { if (view.nodes[x.id]) view.nodes[x.id].classList.remove('sel'); });
      }
    });

    window.addEventListener('resize', function () { refreshWires(); });
  }

  function switchTab(tab) {
    view.tab = tab;
    Array.prototype.forEach.call(view.modal.querySelectorAll('.ms-tab'), function (t) {
      t.classList.toggle('on', t.dataset.tab === tab);
    });
    view.modal.querySelectorAll('[data-pane]').forEach(function (p) {
      p.style.display = (p.dataset.pane === tab) ? (tab === 'visual' ? 'flex' : 'flex') : 'none';
    });
    if (tab === 'code') {
      loadCodeLang($('#msCodeLang').value);
      setTimeout(function () { $('#msCodeArea').focus(); }, 50);
    } else {
      refreshWires();
    }
  }

  function loadCodeLang(lang) {
    view.lang = lang;
    if (codeStore[lang] == null) codeStore[lang] = '';
    if (!codeStore[lang]) codeStore[lang] = ({ js: DEFAULT_JS, lua: DEFAULT_LUA, python: DEFAULT_PY }[lang] || '');
    $('#msCodeArea').value = codeStore[lang];
    updateGutter();
    updateStatus();
    $('#msCodeTip').textContent = lang === 'python'
      ? 'Python 3.12 已内置，首次运行自动加载，无需外部解释器'
      : (lang === 'lua' ? 'Lua 5.3 引擎已内置（fengari）' : 'JavaScript 直接运行在当前页面');
    var cl = $('#msCodeConsole');
    if (cl) cl.textContent = '';
    if (view.ce) { view.ce.setLang(lang); view.ce.refresh(); view.ce.check(); }
  }
  function saveCode() {
    try { localStorage.setItem(CODE_KEY, JSON.stringify(codeStore)); } catch (e) { }
  }
  function loadCode() {
    try {
      var raw = localStorage.getItem(CODE_KEY);
      if (raw) {
        var c = JSON.parse(raw);
        ['js', 'lua', 'python'].forEach(function (k) { if (typeof c[k] === 'string') codeStore[k] = c[k]; });
      }
    } catch (e) { }
    codeStore.js = codeStore.js || DEFAULT_JS;
    codeStore.lua = codeStore.lua || DEFAULT_LUA;
    codeStore.python = codeStore.python || DEFAULT_PY;
    codeStore.js = codeStore.js || DEFAULT_JS;
  }
  function updateGutter() {
    var area = $('#msCodeArea'), g = $('#msGutter');
    if (!area || !g) return;
    /* 行号的行高必须跟代码区一模一样，不然长文件里数字会一行行往下漂 (The gutter must use the very same line height or numbers drift) */
    var lh = getComputedStyle(area).lineHeight;
    if (lh && g.style.lineHeight !== lh) g.style.lineHeight = lh;
    /* 行号必须一行一个，不能被折成两列 (One number per line; never re-wrap them into columns) */
    g.style.whiteSpace = 'pre';
    var lines = area.value.split('\n').length;
    var out = [];
    for (var i = 1; i <= Math.max(lines, 1); i++) out.push(i);
    g.textContent = out.join('\n');
    g.scrollTop = area.scrollTop;
  }
  function updateStatus() {
    var area = $('#msCodeArea'), st = $('#msCodeStatus');
    if (!area || !st) return;
    var lang = $('#msCodeLang').value;
    var lines = area.value.split('\n').length;
    st.textContent = ({ js: 'JavaScript', lua: 'Lua', python: t('Python 3.12（内置）') }[lang] || lang) + ' · ' + lines + ' ' + t('行') + ' · ' + area.value.length + ' ' + t('字符');
    try { localStorage.setItem(LS_LANG, lang); } catch (e) { }
  }

  function saveText(filename, text) {
    try {
      var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      toast('已请求保存：' + filename);
    } catch (e) {
      copyText(text);
      toast('当前环境不支持直接下载，已复制到剪贴板');
    }
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('已复制到剪贴板'); }, function () { fallbackCopy(text); });
    } else fallbackCopy(text);
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('已复制到剪贴板'); } catch (e) { toast('复制失败'); }
    ta.remove();
  }

  function open() {
    if (!view.modal) buildShell();
    view.modal.classList.add('open');
    if (!graph.nodes.length) { if (!loadGraph()) newGraph(); }
    renderGraph();
    switchTab('visual');
    updateGutter();
    updateStatus();
  }
  function close() {
    if (!view.modal) return;
    view.modal.classList.remove('open');
    saveGraph(); saveCode();
  }

  /* ---------------- 入口 ---------------- (---------------- entry ----------------) */
  function init() {
    loadCode();
    loadGraph();
    var fab = document.createElement('button');
    fab.id = 'msFab';
    fab.className = 'ms-fab';
    fab.innerHTML = '<b>⌘</b><span>脚本工坊</span>';
    fab.title = '可视化编程 / Python / Lua / JS';
    fab.addEventListener('click', open);
    (function () {
      var stack = document.getElementById('mctFabStack');
      if (!stack) { stack = document.createElement('div'); stack.id = 'mctFabStack'; document.body.appendChild(stack); }
      stack.appendChild(fab);
    })();
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && view.modal && view.modal.classList.contains('open')) close();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.MCToolboxStudio = {
    version: VERSION, open: open, close: close, compile: compile,
    getGraph: function () { return JSON.parse(JSON.stringify(graph)); },
    runCode: runCode
  };
})();
