/* 代码编辑器增强：语法高亮 + 自动补全 + 语法错误定位（行/列） (Shared code editor: syntax highlight + autocomplete + error position)
 * 用法 (Usage)：CodeEdit.attach(textarea, { lang:'js' }) ；语言支持 js / yan / python / lua / json / lang / mcfunction / plain
 * 不改变 textarea 本身的行为，只在它下面垫一层彩色文字，并接管补全和报错。 (The textarea keeps working; a coloured layer sits behind it.)
 */
(function (global) {
  'use strict';
  /* 自己的 js 地址，用来算出 codeedit.css 的路径：Shadow DOM 里得单独引一份样式 (Locate our own CSS for shadow roots) */
  var SELF_SRC = '';
  try { SELF_SRC = (document.currentScript && document.currentScript.src) || ''; } catch (e) { }

  /* ---------------- 小工具 (helpers) ---------------- */
  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function el(tag, cls) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    return d;
  }

  /* ---------------- 关键字表 (keyword tables) ---------------- */
  var KW_JS = ('break case catch class const continue debugger default delete do else export extends finally for ' +
    'function if import in instanceof let new of return static super switch this throw try typeof var void while with ' +
    'yield async await get set from as').split(' ');
  var KW_YAN = KW_JS.concat(('func fn type mod use pub end then elif elifnot loop each when struct interface impl ' +
    'let mut val const global local export default pack import shared read only').split(' '));
  var KW_PY = ('False None True and as assert async await break class continue def del elif else except finally for from ' +
    'global if import in is lambda nonlocal not or pass raise return try while with yield match case print range len ' +
    'int str float bool list dict set tuple open self').split(' ');
  var KW_LUA = ('and break do else elseif end false for function goto if in local nil not or repeat return then true until while').split(' ');
  var LIT_JS = ['true', 'false', 'null', 'undefined', 'NaN', 'Infinity'];
  var LIT_PY = ['True', 'False', 'None'];
  var LIT_LUA = ['true', 'false', 'nil'];

  /* 补全用的候选词：语言自带 + 这套工具自己的 API (Completion words: language + this app's API) */
  var API_CTX = ['toast', 'panel', 'copy', 'get', 'set', 'open', 'openUrl', 'log', 'info'];
  var API_NET = ['http', 'get', 'post', 'request', 'fetch'];
  var API_WINDOW = ['alert', 'confirm', 'prompt', 'setTimeout', 'clearTimeout', 'setInterval', 'requestAnimationFrame', 'location', 'navigator', 'open'];
  var API_DOC = ['querySelector', 'querySelectorAll', 'getElementById', 'createElement', 'addEventListener', 'body', 'head'];
  var API_MATH = ['abs', 'ceil', 'floor', 'round', 'max', 'min', 'pow', 'random', 'sqrt', 'PI', 'E'];
  var API_JSON = ['parse', 'stringify'];
  var API_CONSOLE = ['log', 'warn', 'error', 'info', 'table'];
  var API_STORE = ['getItem', 'setItem', 'removeItem', 'clear', 'key', 'length'];
  var API_STR = ['length', 'slice', 'substr', 'substring', 'split', 'replace', 'indexOf', 'toLowerCase', 'toUpperCase', 'trim', 'includes', 'startsWith', 'endsWith', 'padStart', 'charAt', 'repeat'];
  var API_ARR = ['length', 'push', 'pop', 'shift', 'unshift', 'slice', 'splice', 'map', 'filter', 'reduce', 'forEach', 'join', 'sort', 'reverse', 'indexOf', 'includes'];
  var API_PANEL = ['title', 'body', 'open', 'close'];

  var OBJECT_MEMBERS = {
    ctx: API_CTX, window: API_WINDOW, document: API_DOC, Math: API_MATH, JSON: API_JSON,
    console: API_CONSOLE, localStorage: API_STORE, net: API_NET, panel: API_PANEL
  };

  /* manifest.json / 常见 JSON 键（写附加包时常用）(Common JSON keys for addon manifests) */
  var JSON_KEYS = ('format_version header modules dependencies uuid version name description min_engine_version type ' +
    'metadata authors license products scripts entry language resource_pack behavior_pack client_data').split(' ');

  /* mcfunction 常用指令 (common commands) */
  var MC_CMDS = ('give tp summon setblock fill clone execute scoreboard effect enchant gamemode kill clear title ' +
    'say tellraw playsound particle function tag team time weather gamerule locate structure').split(' ');
  var MC_CMDS_ZH = ('给 传送 召唤 放置 填充 克隆 执行 计分板 效果 附魔 模式 击杀 清除 标题 说 提示 播放 粒子 函数 标签 队伍 时间 天气 规则 定位 结构').split(' ');

  /* ---------------- 分词 (tokenizer) ---------------- */
  function rule(type, src, flags) { return [type, new RegExp(src, 'y' + (flags || ''))]; }

  var RULES = {
    js: [
      rule('t-cmt', '\\/\\/[^\\n]*'),
      rule('t-cmt', '\\/\\*[\\s\\S]*?\\*\\/'),
      rule('t-str', '`(?:[^`\\\\]|\\\\[\\s\\S])*`'),
      rule('t-str', '"(?:[^"\\\\\\n]|\\\\[\\s\\S])*"'),
      rule('t-str', "'(?:[^'\\\\\\n]|\\\\[\\s\\S])*'"),
      rule('t-num', '0[xX][0-9a-fA-F]+|0[bB][01]+|\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?n?'),
      rule('t-lit', '\\b(?:true|false|null|undefined|NaN|Infinity)\\b'),
      rule('t-kw', '\\b(?:' + KW_JS.join('|') + ')\\b'),
      rule('t-fn', '[A-Za-z_$][\\w$]*(?=\\s*\\()'),
      rule('t-id', '[A-Za-z_$][\\w$]*'),
      rule('t-p', '[{}()\\[\\];,]'),
      rule('t-op', '[+\\-*/%=<>!&|^~?:]+\\.?'),
      rule('t-ws', '\\s+')
    ],
    python: [
      rule('t-cmt', '#[^\\n]*'),
      rule('t-str', '"""[\\s\\S]*?"""'),
      rule('t-str', "'''[\\s\\S]*?'''"),
      rule('t-str', '"(?:[^"\\\\\\n]|\\\\.)*"'),
      rule('t-str', "'(?:[^'\\\\\\n]|\\\\.)*'"),
      rule('t-dec', '@[A-Za-z_][\\w.]*'),
      rule('t-num', '\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?j?\\b'),
      rule('t-lit', '\\b(?:True|False|None)\\b'),
      rule('t-kw', '\\b(?:' + KW_PY.join('|') + ')\\b'),
      rule('t-fn', '[A-Za-z_][\\w]*(?=\\s*\\()'),
      rule('t-id', '[A-Za-z_][\\w]*'),
      rule('t-p', '[{}()\\[\\];,]'),
      rule('t-op', '[+\\-*/%=<>!&|^~:]+'),
      rule('t-ws', '\\s+')
    ],
    lua: [
      rule('t-cmt', '--\\[\\[[\\s\\S]*?\\]\\]'),
      rule('t-cmt', '--[^\\n]*'),
      rule('t-str', '\\[\\[[\\s\\S]*?\\]\\]'),
      rule('t-str', '"(?:[^"\\\\\\n]|\\\\.)*"'),
      rule('t-str', "'(?:[^'\\\\\\n]|\\\\.)*'"),
      rule('t-num', '\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b'),
      rule('t-lit', '\\b(?:true|false|nil)\\b'),
      rule('t-kw', '\\b(?:' + KW_LUA.join('|') + ')\\b'),
      rule('t-fn', '[A-Za-z_][\\w]*(?=\\s*\\()'),
      rule('t-id', '[A-Za-z_][\\w]*'),
      rule('t-p', '[{}()\\[\\];,]|::'),
      rule('t-op', '[+\\-*/%=<>~#^&|]+'),
      rule('t-ws', '\\s+')
    ],
    json: [
      rule('t-cmt', '\\/\\/[^\\n]*'),
      rule('t-key', '"(?:[^"\\\\\\n]|\\\\.)*"(?=\\s*:)'),
      rule('t-str', '"(?:[^"\\\\\\n]|\\\\.)*"'),
      rule('t-num', '-?\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b'),
      rule('t-lit', '\\b(?:true|false|null)\\b'),
      rule('t-p', '[{}\\[\\],:]'),
      rule('t-ws', '\\s+')
    ],
    xml: [
      rule('t-cmt', '<!--[\\s\\S]*?-->'),
      rule('t-key', '<\\/?[A-Za-z0-9:_.-]+'),
      rule('t-p', '\\/?>'),
      rule('t-prop', '[A-Za-z0-9:_.-]+(?==)'),
      rule('t-str', '"[^"]*"|\'[^\']*\''),
      rule('t-id', '[^<>"\']+'),
      rule('t-ws', '\\s+')
    ],
    css: [
      rule('t-cmt', '\\/\\*[\\s\\S]*?\\*\\/'),
      rule('t-str', '"[^"]*"|\'[^\']*\''),
      rule('t-key', '[.#]?[A-Za-z0-9_-]+(?=[^{}]*\\{)'),
      rule('t-prop', '[a-z-]+(?=\\s*:)'),
      rule('t-num', '#[0-9a-fA-F]{3,8}|-?\\d+(?:\\.\\d+)?(?:px|em|rem|%|vh|vw|s|deg)?'),
      rule('t-lit', '!important|@media|@keyframes|@import|@supports'),
      rule('t-p', '[{}();,]'),
      rule('t-id', '[A-Za-z-]+'),
      rule('t-ws', '\\s+')
    ],
    yaml: [
      rule('t-cmt', '#[^\\n]*'),
      rule('t-key', '^[ \\t]*[\\w.$/-]+(?=\\s*:)', 'm'),
      rule('t-str', '"[^"]*"|\'[^\']*\''),
      rule('t-num', '\\b\\d+(?:\\.\\d+)?\\b'),
      rule('t-lit', '\\b(?:true|false|null|yes|no|on|off)\\b'),
      rule('t-p', '[-:\\[\\]{},]'),
      rule('t-id', '[^\\s#:\\[\\]{},]+'),
      rule('t-ws', '\\s+')
    ],
    toml: [
      rule('t-cmt', '#[^\\n]*'),
      rule('t-key', '^[ \\t]*[\\w.$-]+(?=\\s*=)', 'm'),
      rule('t-str', '"""[\\s\\S]*?"""|"[^"]*"|\'[^\']*\''),
      rule('t-num', '\\b\\d+(?:\\.\\d+)?\\b'),
      rule('t-lit', '\\b(?:true|false)\\b'),
      rule('t-p', '[\\[\\]{}=,.]'),
      rule('t-id', '[^\\s#\\[\\]{}=,.]+'),
      rule('t-ws', '\\s+')
    ],
    plain: [
      rule('t-ws', '\\s+')
    ]
  };

  /* 不同地方对语言的叫法统一一下（扩展名 / 旧代码里的写法）(Normalise language aliases) */
  var LANG_ALIAS = {
    py: 'python', ini: 'lang', properties: 'lang', conf: 'lang',
    yml: 'yaml', jsonc: 'json', json5: 'json', mcmeta: 'json',
    ts: 'js', jsx: 'js', mjs: 'js', cjs: 'js', yang: 'yan',
    txt: 'plain', md: 'plain', csv: 'plain', log: 'plain'
  };
  function normLang(lang) {
    if (!lang) return 'js';
    var l = String(lang).toLowerCase();
    return LANG_ALIAS[l] || l;
  }
  RULES.yan = RULES.js;

  /* 逐行着色的语言（.lang / .mcfunction）走单独通道 (Line based languages get their own path) */
  var LINE_LANGS = { lang: 1, mcfunction: 1 };

  function colorizeCode(code, lang) {
    var rules = RULES[lang] || RULES.plain;
    var out = [];
    var i = 0, n = code.length, prev = '', guard = 0;
    while (i < n && guard++ < 400000) {
      var hit = null;
      for (var r = 0; r < rules.length; r++) {
        var re = rules[r][1];
        re.lastIndex = i;
        var m = re.exec(code);
        if (m && m.index === i) { hit = [rules[r][0], m[0]]; break; }
      }
      if (!hit) { hit = ['t-id', code.charAt(i)]; }
      var type = hit[0], text = hit[1];
      /* 点后面的词算属性，跟普通变量分开上色 (Identifiers right after a dot are properties) */
      if (type === 't-id' && prev === '.') type = 't-prop';
      out.push([type, text]);
      if (type === 't-p' || type === 't-op') prev = text;
      else if (type !== 't-ws' && type !== 't-cmt') prev = '';
      i += text.length;
    }
    /* 合并同色片段，少吐点标签 (Merge adjacent tokens of the same colour) */
    var merged = [];
    for (var k = 0; k < out.length; k++) {
      var last = merged[merged.length - 1];
      if (last && last[0] === out[k][0]) last[1] += out[k][1];
      else merged.push([out[k][0], out[k][1]]);
    }
    var html = '';
    for (var j = 0; j < merged.length; j++) {
      if (merged[j][0] === 't-ws') html += esc(merged[j][1]);
      else html += '<span class="' + merged[j][0] + '">' + esc(merged[j][1]) + '</span>';
    }
    return html;
  }

  /* .lang：key=value，%s / %1$s 这类占位符单独上色 (key=value with highlighted placeholders) */
  function colorizeLang(code) {
    var lines = code.split('\n');
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var t = line.trim();
      if (!t) { out.push(''); continue; }
      if (t.charAt(0) === '#' || t.indexOf('//') === 0) { out.push('<span class="t-cmt">' + esc(line) + '</span>'); continue; }
      var eq = line.indexOf('=');
      if (eq < 0) { out.push('<span class="t-id">' + esc(line) + '</span>'); continue; }
      var key = line.slice(0, eq), val = line.slice(eq + 1);
      var vh = esc(val).replace(/(%(\d+\$)?[sd@])/g, '<span class="t-var">$1</span>');
      out.push('<span class="t-key">' + esc(key) + '</span><span class="t-op">=</span><span class="t-str">' + vh + '</span>');
    }
    return out.join('\n');
  }

  /* .mcfunction：第一个词是指令，选择器/坐标/字符串单独上色 (First word is the command; selectors, coords and strings get their own colour) */
  function colorizeMcfunction(code) {
    var lines = code.split('\n');
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var t = line.trim();
      if (!t) { out.push(''); continue; }
      if (t.charAt(0) === '#') { out.push('<span class="t-cmt">' + esc(line) + '</span>'); continue; }
      var lead = line.match(/^\s*/)[0];
      var body = line.slice(lead.length);
      var first = body.match(/^[^\s]+/)[0];
      var rest = body.slice(first.length);
      var rh = esc(rest)
        .replace(/(@[aprsen](\[[^\]]*\])?)/g, '<span class="t-lit">$1</span>')
        .replace(/(~?-?\d+(?:\.\d+)?)/g, '<span class="t-num">$1</span>')
        .replace(/"[^"]*"/g, function (m) { return '<span class="t-str">' + m + '</span>'; });
      out.push(esc(lead) + '<span class="t-fn">' + esc(first) + '</span>' + rh);
    }
    return out.join('\n');
  }

  function colorize(code, lang) {
    if (lang === 'lang') return colorizeLang(code);
    if (lang === 'mcfunction') return colorizeMcfunction(code);
    return colorizeCode(code, lang);
  }

  /* ---------------- 语法检查 (syntax check) ---------------- */
  function posToLineCol(code, pos) {
    var line = 1, col = 1;
    for (var i = 0; i < pos && i < code.length; i++) {
      if (code.charAt(i) === '\n') { line++; col = 1; } else col++;
    }
    return { line: line, col: col };
  }
  function lineStartOffset(code, line) {
    var at = 0, cur = 1;
    while (cur < line) {
      var n = code.indexOf('\n', at);
      if (n < 0) return code.length;
      at = n + 1; cur++;
    }
    return at;
  }

  /* 括号/引号配对扫描：给出行列，比引擎报的 position 更直观 (Bracket and quote scan giving line/column) */
  function bracketScan(code, lang) {
    var stack = [];
    var pairs = { ')': '(', ']': '[', '}': '{' };
    var quote = null, qStart = -1, escFlag = false;
    for (var i = 0; i < code.length; i++) {
      var c = code.charAt(i);
      if (quote) {
        if (escFlag) { escFlag = false; continue; }
        if (c === '\\') { escFlag = true; continue; }
        if (c === quote) { quote = null; continue; }
        if (c === '\n' && quote !== '`') { return { pos: qStart, msg: '字符串少个结尾的 ' + quote }; }
        continue;
      }
      if (c === '/' && code.charAt(i + 1) === '/' && lang !== 'lang') { var e = code.indexOf('\n', i); i = e < 0 ? code.length : e; continue; }
      if (c === '#' && (lang === 'python' || lang === 'lang' || lang === 'mcfunction')) { var e2 = code.indexOf('\n', i); i = e2 < 0 ? code.length : e2; continue; }
      if (c === '"' || c === "'" || (c === '`' && lang !== 'lang')) { quote = c; qStart = i; continue; }
      if (c === '(' || c === '[' || c === '{') { stack.push({ ch: c, pos: i }); continue; }
      if (pairs[c]) {
        var top = stack.pop();
        if (!top) return { pos: i, msg: '多了一个 ' + c };
        if (top.ch !== pairs[c]) return { pos: i, msg: '这里该是 ' + ({ '(': ')', '[': ']', '{': '}' }[top.ch]) + '，却遇到 ' + c };
      }
    }
    if (quote) return { pos: qStart, msg: '字符串少了结尾的 ' + quote };
    if (stack.length) {
      var s = stack[stack.length - 1];
      return { pos: s.pos, msg: '这个 ' + s.ch + ' 没有配上对应的右括号' };
    }
    return null;
  }

  function jsonCheck(code) {
    if (!code.trim()) return null;
    try { JSON.parse(code); return null; } catch (e) {
      var msg = String(e.message || e);
      var pos = -1, line = 0, col = 0;
      var m1 = /line (\d+) column (\d+)/.exec(msg);
      var m2 = /position (\d+)/.exec(msg);
      if (m1) { line = +m1[1]; col = +m1[2]; }
      else if (m2) {
        pos = +m2[1];
        var p = posToLineCol(code, pos);
        line = p.line; col = p.col;
      } else {
        var bs = bracketScan(code, 'json');
        if (bs) { var q = posToLineCol(code, bs.pos); line = q.line; col = q.col; msg = bs.msg; }
      }
      msg = msg.replace(/\s*in JSON at position \d+.*$/, '').replace(/^JSON\.parse:\s*/, '');
      return { line: line || 1, col: col || 1, msg: zhMsg(msg) };
    }
  }

  /* 引擎只说「Unexpected token」不给位置，所以先自己按行挑几个最常见的毛病 (V8 gives no position, so catch the common slips line by line first) */
  /* 浏览器给的错误是英文，翻成人话，看不懂英文也能改 (Turn the engine's English message into plain words) */
  function zhMsg(msg) {
    var m = String(msg || '').replace(/^SyntaxError:\s*/, '');
    var rules = [
      [/Expected ',' or '}' after property value/i, '这里少了个逗号 , 或者少了右大括号 }'],
      [/Expected property name or '}'/i, '这里应该写键名，或者用 } 收尾'],
      [/Expected ':' after property name/i, '键名后面少了冒号 :'],
      [/Expected double-quoted property name/i, '键名要用英文双引号包起来'],
      [/Unterminated string/i, '字符串少了右边的引号 "'],
      [/Unexpected end of JSON input/i, '内容还没写完，结尾缺东西'],
      [/Unexpected non-whitespace character after JSON/i, 'JSON 已经结束了，后面还多写了东西'],
      [/Bad control character in string literal/i, '字符串里混进了不可见的控制字符'],
      [/Unexpected token '?([^']+)'?/i, '这里出现了不该出现的符号 $1'],
      [/Invalid or unexpected token/i, '这里有个符号用错了'],
      [/missing \) after argument list/i, '参数列表少了右括号 )'],
      [/missing \] after element list/i, '数组少了右方括号 ]'],
      [/Unexpected end of input/i, '代码还没写完，结尾缺东西'],
      [/Identifier '([^']+)' has already been declared/i, '变量 $1 重复声明了'],
      [/missing \{ after property list/i, '少了左大括号 {']
    ];
    for (var i = 0; i < rules.length; i++) {
      if (rules[i][0].test(m)) return m.replace(rules[i][0], rules[i][1]).replace(/\s*at position \d+/i, '').replace(/\s+/g, ' ').trim();
    }
    return m;
  }

  function stripLine(raw, lang) {
    var t = raw
      .replace(/"(?:[^"\\]|\\.)*"/g, '""')
      .replace(/'(?:[^'\\]|\\.)*'/g, "''");
    t = (lang === 'python') ? t.replace(/#.*$/, '') : t.replace(/\/\/.*$/, '');
    return t;
  }
  function depthOf(t) {
    var d = 0;
    for (var i = 0; i < t.length; i++) {
      var c = t.charAt(i);
      if (c === '(' || c === '[' || c === '{') d++;
      else if (c === ')' || c === ']' || c === '}') d--;
    }
    return d;
  }

  function lastCodeLine(lines) {
    for (var k = lines.length - 1; k >= 0; k--) { if (lines[k].trim()) return k; }
    return -1;
  }

  function jsLint(code) {
    /* 块注释先抹成空格，免得把注释的斜杠当成没写完的运算符 (Blank out block comments so their slashes are not read as a dangling operator) */
    code = code.replace(/\/\*[\s\S]*?\*\//g, function (m) { return m.replace(/[^\n]/g, ' '); });
    var lines = code.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i];
      var t = stripLine(raw, 'js').trim();
      if (!t) continue;
      var m = /\b(if|for|while|switch|catch)\b(?!\s*\()/.exec(t);
      if (m) return { line: i + 1, col: raw.indexOf(m[1]) + m[0].length + 1, msg: m[1] + ' 后面要紧跟一个左括号 (' };
      m = /\bfunction\b(?!\s*[\w$]*\s*\()/.exec(t);
      if (m) return { line: i + 1, col: raw.indexOf('function') + 9, msg: 'function 后面缺参数括号 (' };
      /* 行尾就一个点，多半是正在敲 ctx. 想看补全，先别红 (A lone trailing dot usually means the member list is being typed) */
      var typingDot = /\.$/.test(t) && i === lastCodeLine(lines);
      if (!typingDot && /(?:[=+\-*/%]|&&|\|\||\.)$/.test(t) && !/[=!<>]=$/.test(t)) {
        return { line: i + 1, col: raw.length, msg: '这一行停在运算符上，语句没写完' };
      }
      if (/^else\s*$/.test(t)) return { line: i + 1, col: raw.length, msg: 'else 后面还缺语句或 {' };
      var dbl = /,\s*,|;;|,,/.exec(t);
      if (dbl) return { line: i + 1, col: raw.indexOf(dbl[0]) + 1, msg: '这里连着两个分隔符，多打了一个' };
    }
    return null;
  }

  function pythonLint(code) {
    var lines = code.split('\n');
    var depth = 0;
    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i];
      var t = stripLine(raw, 'python').trim();
      if (!t) continue;
      var d = depthOf(t);
      if (depth <= 0 && /^(def|class|if|elif|else|for|while|try|except|finally|with|match|case)\b/.test(t)) {
        if (t.indexOf(':') < 0 && d <= 0) {
          return { line: i + 1, col: raw.length, msg: '这一行结尾少了冒号 :' };
        }
      }
      depth += d;
      if (depth < 0) depth = 0;
    }
    return null;
  }

  function jsCheck(code, lang) {
    if (!code.trim()) return null;
    var bs = bracketScan(code, lang);
    if (bs) { var q = posToLineCol(code, bs.pos); return { line: q.line, col: q.col, msg: bs.msg }; }
    var lint = jsLint(code);
    if (lint) return lint;
    /* 最后一行就停在点上，是在敲 ctx. 等着补全，不算错 (A trailing dot means the member list is being typed) */
    var tailLines = code.split('\n');
    var lastIdx = lastCodeLine(tailLines);
    if (lastIdx >= 0 && /\.$/.test(stripLine(tailLines[lastIdx], 'js').trim())) return null;
    try {
      /* 只是编译不执行，能抓语法错 (Compile only, never run) */
      /* eslint-disable no-new-func */
      new Function(code);
      return null;
    } catch (e) {
      var msg = String(e.message || e);
      var line = 1, col = 1;
      var m = /<anonymous>:(\d+):(\d+)/.exec(String(e.stack || ''));
      if (m) { line = +m[1]; col = +m[2]; }
      else {
        /* V8 有时不给位置，那就指到最后一行末尾，别瞎指第 1 行 (V8 sometimes omits the position; point at the end instead of line 1) */
        var t = code.replace(/\s+$/, '');
        var q2 = posToLineCol(code, t.length);
        line = q2.line; col = q2.col;
      }
      return { line: line, col: col, msg: zhMsg(msg) };
    }
  }

  function luaCheck(code) {
    if (!code.trim()) return null;
    var bs = bracketScan(code, 'lua');
    if (bs) { var q = posToLineCol(code, bs.pos); return { line: q.line, col: q.col, msg: bs.msg }; }
    /* if/for/while/function/do 与 end 的粗略配对 (Rough block pairing) */
    var lines = code.split('\n');
    var opens = [];
    var re = /\b(if|for|while|function|do|repeat)\b|\bend\b|\buntil\b/g;
    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i].replace(/--.*$/, '').replace(/"[^"]*"|'[^']*'/g, '""');
      var m;
      re.lastIndex = 0;
      while ((m = re.exec(raw))) {
        if (m[1] === 'do' && /\b(for|while)\b/.test(raw.slice(0, m.index))) continue;
        if (m[1]) opens.push(i + 1);
        else if (m[0] === 'end') { if (!opens.length) return { line: i + 1, col: 1, msg: '多了一个 end' }; opens.pop(); }
        else if (m[0] === 'until') { if (!opens.length) return { line: i + 1, col: 1, msg: '多了一个 until' }; opens.pop(); }
      }
    }
    if (opens.length) return { line: opens[opens.length - 1], col: 1, msg: '这个块没有写 end' };
    return null;
  }

  function langCheck(code) {
    var lines = code.split('\n');
    var seen = {};
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i], t = line.trim();
      if (!t || t.charAt(0) === '#') continue;
      var eq = line.indexOf('=');
      if (eq < 0) return { line: i + 1, col: 1, msg: '这一行没有 = ，应该写成 键=文本' };
      var key = line.slice(0, eq).trim();
      if (!key) return { line: i + 1, col: 1, msg: '= 前面是空的，缺键名' };
      if (seen[key]) return { line: i + 1, col: 1, msg: '键 ' + key + ' 重复了（第 ' + seen[key] + ' 行已经写过）' };
      seen[key] = i + 1;
    }
    return null;
  }

  function pythonCheck(code) {
    if (!code.trim()) return null;
    var bs = bracketScan(code, 'python');
    if (bs) { var q = posToLineCol(code, bs.pos); return { line: q.line, col: q.col, msg: bs.msg }; }
    return pythonLint(code);
  }

  function checkCode(code, lang) {
    lang = normLang(lang);
    try {
      if (lang === 'json') return jsonCheck(code);
      if (lang === 'python') return pythonCheck(code);
      if (lang === 'lua') return luaCheck(code);
      if (lang === 'lang') return langCheck(code);
      if (lang === 'js' || lang === 'yan') return jsCheck(code, lang);
      return null;
    } catch (e) { return null; }
  }

  /* ---------------- 补全候选 (completion candidates) ---------------- */
  function wordsOf(code) {
    var set = Object.create(null);
    var re = /[A-Za-z_$][\w$]{1,}/g, m;
    var guard = 0;
    while ((m = re.exec(code)) && guard++ < 20000) set[m[0]] = 1;
    return set;
  }
  function keysOfJson(code) {
    var set = Object.create(null);
    var re = /"([^"\\]{1,40})"\s*:/g, m;
    while ((m = re.exec(code))) set[m[1]] = 1;
    return set;
  }
  function keysOfLang(code) {
    var set = Object.create(null);
    var lines = code.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var eq = lines[i].indexOf('=');
      if (eq > 0) set[lines[i].slice(0, eq).trim()] = 1;
    }
    return set;
  }

  function baseWords(lang) {
    if (lang === 'js') return KW_JS.concat(LIT_JS);
    if (lang === 'yan') return KW_YAN.concat(LIT_JS);
    if (lang === 'python') return KW_PY;
    if (lang === 'lua') return KW_LUA.concat(LIT_LUA);
    if (lang === 'json') return ['true', 'false', 'null'].concat(JSON_KEYS);
    if (lang === 'mcfunction') return MC_CMDS.concat(MC_CMDS_ZH);
    return [];
  }

  /* ---------------- 编辑器实例 (editor instance) ---------------- */
  function Editor(ta, opts) {
    opts = opts || {};
    this.ta = ta;
    this.lang = normLang(opts.lang);
    this.onCheck = opts.onCheck || null;
    /* 宿主自己已经有检查报告时，可以只保留着色和补全 (Hosts with their own checker can mute the inline lint) */
    this.lint = opts.lint !== false;
    this.box = el('div', 'ce-box');
    ta.parentNode.insertBefore(this.box, ta);
    this.box.appendChild(ta);

    this.hl = el('pre', 'ce-hl');
    this.hl.setAttribute('aria-hidden', 'true');
    this.codeEl = el('code');
    this.hl.appendChild(this.codeEl);
    this.box.insertBefore(this.hl, ta);

    /* 左边那排行号：浮在代码区原来的左侧留白里，代码本身位置不动 (Numbers float inside the code's own left padding) */
    this.gutter = opts.gutter === false ? null : el('div', 'ce-gut');
    if (this.gutter) {
      this.gutIn = el('pre', 'ce-gut-in');
      this.gutter.appendChild(this.gutIn);
      this.box.insertBefore(this.gutter, this.box.firstChild);
    }
    this.gutW = 0;

    this.band = el('div', 'ce-band');
    this.band.hidden = true;
    this.box.insertBefore(this.band, ta);

    this.pop = el('div', 'ce-pop');
    this.pop.hidden = true;
    this.box.appendChild(this.pop);

    this.err = el('div', 'ce-err');
    this.err.hidden = true;
    this.err.addEventListener('click', this.jumpToError.bind(this));
    if (opts.errHost) opts.errHost.appendChild(this.err);
    else if (this.box.parentNode) this.box.parentNode.insertBefore(this.err, this.box);

    this.sel = -1;
    this.items = [];
    /* 读底色要在加 ce-ta 类之前：那个类一加，背景就是透明的了 (Read the background before the class makes it transparent) */
    this._bg0 = getComputedStyle(ta).backgroundColor;
    ta.classList.add('ce-ta');
    ta.setAttribute('spellcheck', 'false');
    ta.setAttribute('autocomplete', 'off');
    ta.setAttribute('autocapitalize', 'off');

    this._syncStyle();
    this.refresh();

    var self = this;
    this._onInput = function () {
      self.refresh();
      self.scheduleCheck();
      self.maybeComplete();
    };
    this._onScroll = function () { self.syncScroll(); self.hidePop(); };
    this._onKey = function (e) { self.onKey(e); };
    this._onBlur = function () { setTimeout(function () { self.hidePop(); }, 120); };
    this._onFocus = function () { self.refresh(); };

    ta.addEventListener('input', this._onInput);
    ta.addEventListener('scroll', this._onScroll);
    ta.addEventListener('keydown', this._onKey, true);
    ta.addEventListener('blur', this._onBlur);
    ta.addEventListener('focus', this._onFocus);
    ta.addEventListener('click', function () { self.hidePop(); });

    /* 自动换行开关是改容器 class 的，尺寸不会变，得盯着 class 才跟得上 (Watch the wrap toggle's class change) */
    try {
      var wrapHost = this.box.closest ? this.box.closest('.codeedit, .cw-on, textarea') : null;
      if (wrapHost && window.MutationObserver) {
        this._mo = new MutationObserver(function () { self.refresh(); });
        this._mo.observe(wrapHost, { attributes: true, attributeFilter: ['class'] });
      }
    } catch (e) { }

    if (window.ResizeObserver) {
      /* 尺寸没变就不动，变了也放到下一帧再改：行号栏一改宽度会让输入框跟着变，同步改会触发
         “ResizeObserver loop” 报错条 (Only react to real size changes, and re-layout next frame) */
      this._lastW = -1; this._lastH = -1;
      this._ro = new ResizeObserver(function () {
        var w = ta.clientWidth, h = ta.clientHeight;
        if (w === self._lastW && h === self._lastH) return;
        self._lastW = w; self._lastH = h;
        if (self._rafPend) return;
        self._rafPend = true;
        var run = function () {
          self._rafPend = false;
          self._syncStyle();
          self.refresh();
        };
        if (window.requestAnimationFrame) requestAnimationFrame(run); else setTimeout(run, 16);
      });
      this._ro.observe(ta);
    }
    ta.__ce = this;
  }

  Editor.prototype._syncStyle = function () {
    var ta = this.ta, cs = getComputedStyle(ta);
    /* 底色只认第一次读到的：后面输入框被改成透明，再读就只有透明了 (Remember the original background: the textarea is transparent after the first pass) */
    if (!this._bg0) this._bg0 = cs.backgroundColor;
    var bg0 = this._bg0;
    var st = this.hl.style;
    ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'tabSize',
      'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'whiteSpace', 'wordSpacing', 'textIndent'].forEach(function (k) {
        st[k] = cs[k];
      });
    st.whiteSpace = 'pre';
    /* 输入框自己有边框时，彩色层要往里让同样的距离，字才对得齐 (Offset the layer by the textarea's own border so glyphs line up) */
    st.left = (parseFloat(cs.borderLeftWidth) || 0) + 'px';
    st.top = (parseFloat(cs.borderTopWidth) || 0) + 'px';
    st.right = (parseFloat(cs.borderRightWidth) || 0) + 'px';
    st.bottom = (parseFloat(cs.borderBottomWidth) || 0) + 'px';
    this.hl.classList.toggle('wrap', cs.whiteSpace !== 'pre' && cs.whiteSpace !== 'nowrap');
    /* 文本透明，颜色全靠下面那层 (Text goes transparent; the colour comes from the layer below) */
    ta.style.color = 'transparent';
    ta.style.caretColor = cs.color === 'rgba(0, 0, 0, 0)' ? '#e8eefc' : cs.color;
    ta.style.background = 'transparent';
    this.box.style.background = (bg0 === 'rgba(0, 0, 0, 0)' || !bg0) ? '#0f1115' : bg0;
    /* 浅色背景（文字索引那个 .lang 窗口是米白）自动换浅色配色，不然浅底浅字看不见 (Auto light palette on light backgrounds) */
    var rgb = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(bg0);
    var light = rgb ? ((+rgb[1] * 0.299 + +rgb[2] * 0.587 + +rgb[3] * 0.114) > 150) : false;
    this.box.classList.toggle('ce-light', light);
    this.lineHeight = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) * 1.6) || 20;
    this.padTop = parseFloat(cs.paddingTop) || 0;
    /* 行号栏的字体、行高、上下留白要跟代码一模一样，数字才跟行对得上 (Match the gutter to the code metrics) */
    if (this.gutter) {
      var gs = this.gutIn.style;
      gs.fontFamily = cs.fontFamily;
      gs.fontSize = cs.fontSize;
      gs.lineHeight = this.lineHeight + 'px';
      gs.paddingTop = this.padTop + 'px';
      gs.paddingBottom = (parseFloat(cs.paddingBottom) || 0) + 'px';
      this.gutter.style.marginTop = (parseFloat(cs.borderTopWidth) || 0) + 'px';
      this.gutter.style.marginBottom = (parseFloat(cs.borderBottomWidth) || 0) + 'px';
      this.gutter.style.background = (bg0 === 'rgba(0, 0, 0, 0)' || !bg0) ? '#0b0e13' : bg0;
    }
  };

  /* 折行模式下量出每一行实际占的位置：一行折成三行时，下一个数字要往下让三行 (Measure where each line really starts when wrapping) */
  Editor.prototype._wrapTops = function (lines) {
    var ta = this.ta, cs = getComputedStyle(ta);
    if (!this._mirror) {
      this._mirror = el('div', 'ce-mirror');
      document.body.appendChild(this._mirror);
    }
    var m = this._mirror, st = m.style;
    st.position = 'absolute';
    st.left = '-9999px';
    st.top = '0';
    st.visibility = 'hidden';
    st.margin = '0';
    st.padding = '0';
    st.fontFamily = cs.fontFamily;
    st.fontSize = cs.fontSize;
    st.lineHeight = cs.lineHeight;
    st.letterSpacing = cs.letterSpacing;
    st.whiteSpace = 'pre-wrap';
    st.overflowWrap = 'anywhere';
    st.wordBreak = 'break-word';
    var padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
    st.width = Math.max(40, ta.clientWidth - padL - padR) + 'px';
    var frag = document.createDocumentFragment(), boxes = [];
    for (var i = 0; i < lines.length; i++) {
      var d = el('div');
      d.textContent = lines[i] || '\u200b';
      frag.appendChild(d);
      boxes.push(d);
    }
    m.appendChild(frag);
    var tops = [], base = boxes.length ? boxes[0].offsetTop : 0;
    for (var j = 0; j < boxes.length; j++) tops.push(boxes[j].offsetTop - base);
    m.innerHTML = '';
    return tops;
  };

  /* 量「最多位数那个行号」有多宽 (Width of the widest line number) */
  Editor.prototype._numWidth = function (n) {
    if (!this._mirror) {
      this._mirror = el('div', 'ce-mirror');
      document.body.appendChild(this._mirror);
    }
    var m = this._mirror, cs = getComputedStyle(this.ta);
    var st = m.style;
    st.position = 'absolute';
    st.left = '-9999px';
    st.top = '0';
    st.visibility = 'hidden';
    st.margin = '0';
    st.padding = '0';
    st.width = 'auto';
    st.whiteSpace = 'pre';
    st.fontFamily = cs.fontFamily;
    st.fontSize = cs.fontSize;
    st.lineHeight = cs.lineHeight;
    st.letterSpacing = cs.letterSpacing;
    m.textContent = String(n);
    var w = m.offsetWidth;
    m.textContent = '';
    return w;
  };

  /* 重画行号：行数变了才重组文字，宽度变了就把彩色层往右让 (Repaint line numbers, shift the colour layer when the width changes) */
  Editor.prototype.paintGutter = function () {
    if (!this.gutter) return;
    var lines = this.ta.value.split('\n');
    var n = lines.length;
    var wrap = this.hl.classList.contains('wrap');
    if (wrap && n <= 1500) {
      /* 折行：每个数字单独摆到它那一行真正的位置上 (Wrapped: pin every number to its real line) */
      if (this._gMode !== 'wrap' || this._gn !== n) {
        this._gMode = 'wrap';
        this._gn = n;
        var html = [];
        for (var a = 0; a < n; a++) html.push('<span>' + (a + 1) + '</span>');
        this.gutIn.innerHTML = html.join('');
        this._gSpans = this.gutIn.getElementsByTagName('span');
      }
      var tops = this._wrapTops(lines);
      /* 代码区上方还有内边距，数字要跟着下移同样的距离 (Offset by the code's top padding) */
      for (var b = 0; b < this._gSpans.length; b++) this._gSpans[b].style.top = ((tops[b] || 0) + this.padTop) + 'px';
      this.gutter.classList.add('ce-gut-abs');
      this._gn = n;
    } else {
      this.gutter.classList.remove('ce-gut-abs');
      if (this._gMode !== 'plain' || n !== this._gn) {
        this._gMode = 'plain';
        this._gn = n;
        var out = new Array(n);
        for (var i = 0; i < n; i++) out[i] = i + 1;
        this.gutIn.textContent = out.join('\n');
      }
    }
    var cs2 = getComputedStyle(this.ta);
    var padL = parseFloat(cs2.paddingLeft) || 0;
    /* 折行模式下数字是绝对定位的，宽度得另外量：按最大行号的字宽算 (Absolute numbers need their own width measurement) */
    var need = wrap ? (this._numWidth(n) + 14) : (this.gutIn.scrollWidth + 2);
    /* 左边留白不够放数字时才把代码往右挤一点，够宽就完全借用留白 (Only nudge the code right when the padding is too narrow) */
    if (padL < need) {
      padL = need;
      this.ta.style.paddingLeft = need + 'px';
      this.hl.style.paddingLeft = need + 'px';
    }
    this.gutter.style.width = padL + 'px';
    this.gutW = padL;
    if (this.band) this.band.style.left = padL + 'px';
  };

  Editor.prototype.setLang = function (lang) {
    lang = normLang(lang);
    if (!lang || lang === this.lang) return;
    this.lang = lang;
    this.hidePop();
    this.refresh();
    this.scheduleCheck();
  };

  Editor.prototype.refresh = function () {
    var code = this.ta.value;
    var tcs = getComputedStyle(this.ta);
    var ws = tcs.whiteSpace;
    var wrap = ws !== 'pre' && ws !== 'nowrap';
    /* 折行时两层都要折，且折法一致，不然彩色层和输入层对不上 (Both layers must wrap the same way) */
    this.hl.classList.toggle('wrap', wrap);
    this.hl.style.whiteSpace = wrap ? 'pre-wrap' : 'pre';
    this.hl.style.overflowWrap = wrap ? tcs.overflowWrap : 'normal';
    this.hl.style.wordBreak = wrap ? tcs.wordBreak : 'normal';
    /* 结尾补一个换行占位，滚动到底时下面那层不会少一行 (Trailing newline keeps the layer aligned at the end) */
    var html = colorize(code, this.lang);
    this.codeEl.innerHTML = html + '\n';
    this.paintGutter();
    this.syncScroll();
  };

  Editor.prototype.syncScroll = function () {
    var ta = this.ta;
    this.codeEl.style.transform = 'translate(' + (-ta.scrollLeft) + 'px,' + (-ta.scrollTop) + 'px)';
    /* 行号跟着竖向滚动走，横向不动 (Numbers follow vertical scroll only) */
    if (this.gutIn) this.gutIn.style.transform = 'translate(0,' + (-ta.scrollTop) + 'px)';
    if (!this.band.hidden && this.errLine) {
      this.band.style.top = (this.padTop + (this.errLine - 1) * this.lineHeight - ta.scrollTop) + 'px';
    }
  };

  /* ---------------- 报错 ---------------- */
  Editor.prototype.scheduleCheck = function () {
    var self = this;
    if (!this.lint) return;
    clearTimeout(this._checkTimer);
    this._checkTimer = setTimeout(function () { self.check(); }, 320);
  };

  Editor.prototype.check = function () {
    var res = checkCode(this.ta.value, this.lang);
    this.showError(res);
    if (this.onCheck) { try { this.onCheck(res); } catch (e) { } }
    return res;
  };

  Editor.prototype.showError = function (res) {
    if (!res) {
      this.err.hidden = true;
      this.err.textContent = '';
      this.band.hidden = true;
      this.errLine = 0;
      this.ta.removeAttribute('data-ce-error');
      return;
    }
    this.errLine = res.line;
    this.err.hidden = false;
    this.err.innerHTML = '<b>第 ' + res.line + ' 行 · 第 ' + res.col + ' 列</b><span>' + esc(res.msg) + '</span><i>点这里跳过去</i>';
    this.ta.setAttribute('data-ce-error', '1');
    this.band.hidden = false;
    this.band.style.height = this.lineHeight + 'px';
    this.syncScroll();
  };

  Editor.prototype.jumpToError = function () {
    if (!this.errLine) return;
    var off = lineStartOffset(this.ta.value, this.errLine);
    this.ta.focus();
    this.ta.setSelectionRange(off, off);
    var top = Math.max(0, (this.errLine - 3) * this.lineHeight);
    this.ta.scrollTop = top;
    this.syncScroll();
  };

  /* ---------------- 自动补全 ---------------- */
  Editor.prototype.contextPrefix = function () {
    var ta = this.ta, pos = ta.selectionStart;
    if (pos !== ta.selectionEnd) return null;
    var before = ta.value.slice(0, pos);
    var m = /([A-Za-z_$][\w$]*)\.([\w$]*)$/.exec(before);
    if (m) return { kind: 'member', obj: m[1], word: m[2] };
    m = /([\w$]{1,})$/.exec(before);
    if (m) return { kind: 'word', word: m[1] };
    return { kind: 'word', word: '' };
  };

  Editor.prototype.maybeComplete = function () {
    var ctx = this.contextPrefix();
    if (!ctx) return this.hidePop();
    if (ctx.kind === 'word' && !ctx.word) return this.hidePop();
    var list = this.candidates(ctx);
    if (!list.length) return this.hidePop();
    this.showPop(list.map(function (w) { return { label: w, insert: w, kind: ctx.kind }; }), ctx);
  };

  Editor.prototype.candidates = function (ctx) {
    var lang = this.lang, code = this.ta.value;
    var out = [], set = Object.create(null);
    function push(arr) { for (var i = 0; i < arr.length; i++) if (!set[arr[i]]) { set[arr[i]] = 1; out.push(arr[i]); } }
    var word = ctx.word || '';
    var low = word.toLowerCase();

    if (ctx.kind === 'member') {
      var members = OBJECT_MEMBERS[ctx.obj] || null;
      if (!members) {
        /* 普通对象/字符串/数组：给字符串和数组的常用方法 (Common string and array members) */
        members = API_STR.concat(API_ARR);
      }
      push(members.filter(function (w) { return !word || w.toLowerCase().indexOf(low) === 0; }));
      return out.slice(0, 12);
    }

    if (lang === 'json') {
      push(Object.keys(keysOfJson(code)));
      push(JSON_KEYS);
    } else if (lang === 'lang') {
      push(Object.keys(keysOfLang(code)).filter(function (k) { return k !== word; }));
      push(['%s', '%d', '%1$s']);
    } else if (lang === 'mcfunction') {
      push(MC_CMDS.concat(MC_CMDS_ZH));
    } else {
      push(baseWords(lang));
      push(Object.keys(wordsOf(code)));
      if (lang === 'js' || lang === 'yan') {
        push(['ctx', 'net', 'panel', 'localStorage', 'window', 'document', 'Math', 'JSON', 'console']);
      }
    }
    var filtered = out.filter(function (w) {
      if (!word) return true;
      var wl = w.toLowerCase();
      return w !== word && wl.indexOf(low) === 0;
    });
    /* 前缀命中的排前面，短词优先 (Prefix matches first, shorter first) */
    filtered.sort(function (a, b) {
      var ai = a.toLowerCase().indexOf(low), bi = b.toLowerCase().indexOf(low);
      if (ai !== bi) return ai - bi;
      return a.length - b.length;
    });
    return filtered.slice(0, 12);
  };

  Editor.prototype.caretXY = function () {
    var ta = this.ta, cs = getComputedStyle(ta);
    var mirror = el('div');
    var st = mirror.style;
    ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textTransform', 'wordSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'].forEach(function (k) { st[k] = cs[k]; });
    st.position = 'absolute';
    st.visibility = 'hidden';
    st.whiteSpace = cs.whiteSpace === 'pre' ? 'pre' : 'pre-wrap';
    st.width = ta.clientWidth + 'px';
    st.top = '0'; st.left = '0';
    mirror.textContent = ta.value.slice(0, ta.selectionStart);
    var marker = el('span');
    marker.textContent = '\u200b';
    mirror.appendChild(marker);
    document.body.appendChild(mirror);
    var x = marker.offsetLeft - ta.scrollLeft;
    var y = marker.offsetTop - ta.scrollTop + this.lineHeight;
    var rect = ta.getBoundingClientRect();
    var boxRect = this.box.getBoundingClientRect();
    document.body.removeChild(mirror);
    return { x: Math.max(0, x), y: Math.max(0, y), boxW: boxRect.width, boxH: boxRect.height };
  };

  Editor.prototype.showPop = function (items, ctx) {
    var self = this;
    this.items = items;
    this.ctx = ctx;
    this.sel = 0;
    this.pop.innerHTML = '';
    items.forEach(function (it, i) {
      var d = el('div', 'ce-item' + (i === 0 ? ' on' : ''));
      var ik = it.kind === 'member' ? '·' : 'abc';
      d.innerHTML = '<i>' + ik + '</i><b>' + esc(it.label) + '</b>';
      d.addEventListener('mousedown', function (e) { e.preventDefault(); self.apply(i); });
      self.pop.appendChild(d);
    });
    var p = this.caretXY();
    this.pop.hidden = false;
    var ph = this.pop.offsetHeight, pw = this.pop.offsetWidth;
    var left = Math.min(p.x, Math.max(0, p.boxW - pw - 6));
    var top = p.y;
    if (top + ph > p.boxH) top = Math.max(0, p.y - this.lineHeight - ph);
    this.pop.style.left = left + 'px';
    this.pop.style.top = top + 'px';
  };

  Editor.prototype.hidePop = function () {
    if (this.pop) this.pop.hidden = true;
    this.items = [];
    this.sel = -1;
  };

  Editor.prototype.apply = function (idx) {
    var it = this.items[idx];
    if (!it) return;
    var ta = this.ta, pos = ta.selectionStart;
    var before = ta.value.slice(0, pos), after = ta.value.slice(ta.selectionEnd);
    var m = /([\w$]*)$/.exec(before);
    var start = pos - (m ? m[1].length : 0);
    var text = it.insert + (this.lang === 'json' && this.ctx && this.ctx.kind === 'member' ? '' : '');
    ta.value = ta.value.slice(0, start) + text + after;
    var caret = start + text.length;
    ta.setSelectionRange(caret, caret);
    this.hidePop();
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  };

  Editor.prototype.onKey = function (e) {
    var open = !this.pop.hidden && this.items.length;
    if (open) {
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); this.move(1); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); this.move(-1); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); this.apply(this.sel); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.hidePop(); return; }
    }
    /* Ctrl+空格 手动叫出补全 (Ctrl+Space asks for completion) */
    if ((e.ctrlKey || e.metaKey) && e.key === ' ') { e.preventDefault(); e.stopPropagation(); this.maybeComplete(); return; }
  };

  Editor.prototype.move = function (d) {
    if (!this.items.length) return;
    this.sel = (this.sel + d + this.items.length) % this.items.length;
    var kids = this.pop.children;
    for (var i = 0; i < kids.length; i++) kids[i].classList.toggle('on', i === this.sel);
    var on = kids[this.sel];
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
  };

  Editor.prototype.destroy = function () {
    if (this._ro) this._ro.disconnect();
    if (this._mo) this._mo.disconnect();
    clearTimeout(this._checkTimer);
  };

  /* ---------------- 挂载入口 (attach entry) ---------------- */
  function attach(ta, opts) {
    if (!ta) return null;
    if (ta.__ce) {
      if (opts && opts.lang) ta.__ce.setLang(opts.lang);
      return ta.__ce;
    }
    try { return new Editor(ta, opts || {}); } catch (e) { return null; }
  }

  /* 按内容猜语言：给“一堆 JSON 输入框”自动上色用 (Guess the language for generic JSON textareas) */
  function guessLang(text) {
    var t = (text || '').trim();
    if (!t) return 'json';
    if (/^[\[{]/.test(t)) return 'json';
    if (/^\s*#/.test(t) || /^\s*(def |import |from )/.test(t)) return 'python';
    if (/^\s*(local |function |--)/.test(t)) return 'lua';
    if (/[\w$]+\s*\(|=>|function .*\(/.test(t)) return 'js';
    return 'plain';
  }

  /* 自动扫页面里 class="code" 的输入框（NBT / JSON 那些）(Auto-attach to generic .code textareas) */
  function autoScan(root) {
    var host = root || document;
    var list = host.querySelectorAll ? host.querySelectorAll('textarea.code:not([data-ce-skip])') : [];
    for (var i = 0; i < list.length; i++) {
      var ta = list[i];
      if (ta.__ce) continue;
      var lang = ta.getAttribute('data-ce-lang') || guessLang(ta.value);
      if (lang === 'plain') continue;
      if (ta.value.length > 400000) continue;
      attach(ta, { lang: lang });
    }
  }

  /* 样式路径：把 js/codeedit.js 换成 codeedit.css (Swap the script path for the stylesheet path) */
  function cssHref() {
    if (!SELF_SRC) return 'codeedit.css';
    return SELF_SRC.replace(/js\/codeedit\.js(\?.*)?$/, 'codeedit.css');
  }

  /* 给 Shadow DOM 塞一份样式表，只塞一次 (Inject the stylesheet into a shadow root once) */
  function ensureShadowCss(ta) {
    var sr = ta && ta.getRootNode ? ta.getRootNode() : null;
    if (!sr || sr === document || sr.nodeType !== 11 || !sr.host) return false;
    if (sr.__ceCss) return true;
    try {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = cssHref();
      link.setAttribute('data-ce-css', '1');
      sr.appendChild(link);
      sr.__ceCss = link;
      return true;
    } catch (e) { return false; }
  }

  /* 给 Shadow DOM 里的输入框接入编辑器 (Attach inside a shadow root) */
  function attachDeep(ta, opts) {
    opts = opts || {};
    ensureShadowCss(ta);
    var inst = attach(ta, opts);
    if (opts.noclip && inst && inst.box) inst.box.classList.add('ce-noclip');
    return inst;
  }

  var scanTimer = 0;
  function scheduleAutoScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(function () { autoScan(document); }, 240);
  }
  if (document.addEventListener) {
    document.addEventListener('DOMContentLoaded', function () {
      if (window.MutationObserver) {
        try {
          new MutationObserver(scheduleAutoScan).observe(document.body, { childList: true, subtree: true });
        } catch (e) { }
      }
      scheduleAutoScan();
    });
  }

  global.CodeEdit = {
    attach: attach,
    attachDeep: attachDeep,
    shadowCss: ensureShadowCss,
    autoScan: autoScan,
    colorize: colorize,
    check: checkCode,
    guessLang: guessLang,
    normLang: normLang,
    version: '1.0.0'
  };
})(window);
