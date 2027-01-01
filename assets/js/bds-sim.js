/* MC工具箱 · BDS 模拟器 (MC Toolbox · BDS simulator)
   用本地档案模拟一遍「真开服之后会发生什么」：server.properties 是否合法、世界与附加包清单是否对得上、
   老客户端会不会被最低版本挡在门外、局域网广播里客户端能不能看到这个名字、这个名字在名录里有没有被占。

   它不启动真正的 BDS，也不联网开服；它按基岩版的规则做静态演算，把「必然失败」的配置提前挑出来。
   (Runs the open-a-real-server scenario against a local profile: properties validity, world & pack manifests,
   whether an old client is refused by the minimum version, what the LAN broadcast advertises, and whether
   the name is already taken. It does not boot a real BDS; it statically applies Bedrock's rules.) */
(function () {
  'use strict';

  var host = document.createElement('div');
  host.id = 'mctBdsHost';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  /* ---------------- 文案（zh_CN / zh_TW / en_US，其余语言退英文） ---------------- */
  var L = {
    zh_CN: {
      title: 'BDS 模拟器', fab: 'BDS 体检', close: '关闭',
      intro: '选一个服务器档案，选一个「模拟客户端版本」，按基岩版的规则演算一遍开服流程。不联网、不启动真服务端。',
      pickSrv: '服务器档案', pickCli: '模拟客户端版本', run: '开始体检', rerun: '再体检一次',
      noSrv: '还没有服务器档案，先去「服务器」里建一份。',
      verdictOk: '体检通过：这份配置按当前规则可以开起来，客户端能按名字找到它。',
      verdictWarn: '基本能开，但有 %n 处要注意（黄色那条写着原因）。',
      verdictFail: '体检不通过：有 %n 处硬伤，照这样开服客户端连不上或者会崩。',
      secProp: '服务端配置', secPack: '世界与附加包', secCli: '客户端版本', secName: '名字与发现',
      motdTitle: '局域网广播预览（客户端「好友/局域网」列表里会这样显示）',
      motdHint: 'MOTD 用分号分隔，名字里带分号会让客户端截断后面的字段——体检会拦这个。',
      nameOk: '名字可用：本机档案和公共名录里都没有同名的。',
      nameLocal: '本机已有同名档案「%s」，客户端可能拉到另一份配置。',
      nameReg: '公共名录里「%s」已被 %s 占用，别人再建同名会指错服务器。',
      nameBad: '名字里有分号，客户端列表会把后面的字段吃掉。',
      nameEmpty: '名字是空的，局域网列表里会显示成一条没有名字的服务器。',
      export: '导出体检报告',
      exported: '已导出：%s',
      reportTitle: 'BDS 体检报告',
      cliReject: '模拟客户端 %s 低于最低版本 %s —— 引擎层直接拒连（min_engine_version 拦的就是这个）。',
      cliPass: '模拟客户端 %s ≥ 最低版本 %s，握手不会被拦。',
      propPort: '端口 %s', propMax: '最大玩家 %s', propName: '服务器名「%s」',
      propTex: '强制客户端装资源包：%s',
      texOnNoRes: '开着「强制客户端装资源包」，但服务器里一个资源包都没有 —— 客户端会卡在下载资源包那一步。',
      texOffHasRes: '有资源包但没开强制安装，玩家可能看不到材质（用默认材质进服）。',
      packUuidDup: '有两个附加包用了同一个 UUID：%s。',
      packNoManifest: '「%s」里没有 manifest.json，BDS 认不出来。',
      packBadVer: '「%s」的版本号不是三段数字。',
      packResOk: '资源包 %r 个、行为包 %b 个，清单能对上。',
      packRefMiss: '世界清单引用的 %s 在包里找不到对应 manifest。',
      packNone: '没有附加包，只用工具自带的世界设置包。',
      roleBad: '玩家「%s」的权限档位不认识（%s），导出后 BDS 会忽略这一条。',
      okMark: '通过', warnMark: '注意', failMark: '不通过',
      done: '演算完成，共 %n 项检查。'
    },
    zh_TW: {
      title: 'BDS 模擬器', fab: 'BDS 健檢', close: '關閉',
      intro: '選一個伺服器檔案，選一個「模擬用戶端版本」，按基岩版的規則演算一次開服流程。不連網、不啟動真伺服端。',
      pickSrv: '伺服器檔案', pickCli: '模擬用戶端版本', run: '開始健檢', rerun: '再健檢一次',
      noSrv: '還沒有伺服器檔案，先去「伺服器」裡建一份。',
      verdictOk: '健檢通過：這份設定按目前規則可以開起來，用戶端能按名字找到它。',
      verdictWarn: '大致能開，但有 %n 處要留意（黃色那條寫著原因）。',
      verdictFail: '健檢不通過：有 %n 處硬傷，照這樣開服用戶端連不上或會崩。',
      secProp: '伺服端設定', secPack: '世界與附加包', secCli: '用戶端版本', secName: '名字與發現',
      motdTitle: '區域網路廣播預覽（用戶端「好友/區域網路」清單裡會這樣顯示）',
      motdHint: 'MOTD 用分號分隔，名字裡帶分號會讓用戶端截斷後面的欄位——健檢會攔這個。',
      nameOk: '名字可用：本機檔案和公開名錄裡都沒有同名的。',
      nameLocal: '本機已有同名檔案「%s」，用戶端可能拉到另一份設定。',
      nameReg: '公開名錄裡「%s」已被 %s 佔用，別人再建同名會指錯伺服器。',
      nameBad: '名字裡有分號，用戶端清單會把後面的欄位吃掉。',
      nameEmpty: '名字是空的，區域網路清單裡會顯示成一條沒有名字的伺服器。',
      export: '匯出健檢報告',
      exported: '已匯出：%s',
      reportTitle: 'BDS 健檢報告',
      cliReject: '模擬用戶端 %s 低於最低版本 %s —— 引擎層直接拒連（min_engine_version 攔的就是這個）。',
      cliPass: '模擬用戶端 %s ≥ 最低版本 %s，握手不會被攔。',
      propPort: '連接埠 %s', propMax: '最大玩家 %s', propName: '伺服器名「%s」',
      propTex: '強制用戶端裝資源包：%s',
      texOnNoRes: '開著「強制用戶端裝資源包」，但伺服器裡一個資源包都沒有 —— 用戶端會卡在下載資源包那一步。',
      texOffHasRes: '有資源包但沒開強制安裝，玩家可能看不到材質（用預設材質進服）。',
      packUuidDup: '有兩個附加包用了同一個 UUID：%s。',
      packNoManifest: '「%s」裡沒有 manifest.json，BDS 認不出來。',
      packBadVer: '「%s」的版本號不是三段數字。',
      packResOk: '資源包 %r 個、行為包 %b 個，清單能對上。',
      packRefMiss: '世界清單引用的 %s 在包裡找不到對應 manifest。',
      packNone: '沒有附加包，只用工具自帶的世界設定包。',
      roleBad: '玩家「%s」的權限檔位不認識（%s），匯出後 BDS 會忽略這一條。',
      okMark: '通過', warnMark: '注意', failMark: '不通過',
      done: '演算完成，共 %n 項檢查。'
    },
    en_US: {
      title: 'BDS Simulator', fab: 'BDS check', close: 'Close',
      intro: 'Pick a server profile and a simulated client version; the opening sequence is worked out by the Bedrock rules. Nothing is booted and nothing goes online.',
      pickSrv: 'Server profile', pickCli: 'Simulated client', run: 'Run check', rerun: 'Run again',
      noSrv: 'No profile yet — create one in Servers first.',
      verdictOk: 'Passed: with these settings the server opens and clients can find it by name.',
      verdictWarn: 'Mostly fine, but %n item(s) deserve a look (the amber one says why).',
      verdictFail: 'Failed: %n blocking problem(s) — clients will not connect or will crash.',
      secProp: 'Server properties', secPack: 'World & packs', secCli: 'Client version', secName: 'Name & discovery',
      motdTitle: 'LAN broadcast preview (what the client list will show)',
      motdHint: 'MOTD fields are semicolon-separated; a semicolon in the name truncates the rest.',
      nameOk: 'Name is free: neither this device nor the public registry has it.',
      nameLocal: 'A local profile already uses the name “%s”; clients may pull the other profile.',
      nameReg: '“%s” is registered to %s in the public registry.',
      nameBad: 'The name contains a semicolon; the client list will swallow the following fields.',
      nameEmpty: 'The name is empty; the LAN list will show a nameless server.',
      export: 'Export report',
      exported: 'Exported: %s',
      reportTitle: 'BDS check report',
      cliReject: 'Simulated client %s is below the minimum %s — the engine refuses the connection.',
      cliPass: 'Simulated client %s meets the minimum %s.',
      propPort: 'Port %s', propMax: 'Max players %s', propName: 'Server name “%s”',
      propTex: 'Require client packs: %s',
      texOnNoRes: '“Require client packs” is on but there is no resource pack — clients stall on the download step.',
      texOffHasRes: 'Resource packs exist but are not required; players may see default textures.',
      packUuidDup: 'Two packs share the UUID %s.',
      packNoManifest: '“%s” has no manifest.json; BDS will not recognise it.',
      packBadVer: '“%s” has a malformed version.',
      packResOk: '%r resource pack(s), %b behaviour pack(s); manifests line up.',
      packRefMiss: 'The world list references %s but no manifest matches it.',
      packNone: 'No add-on packs; only the built-in world-settings pack.',
      roleBad: 'Player “%s” has an unknown role (%s); BDS will ignore the entry.',
      okMark: 'OK', warnMark: 'WARN', failMark: 'FAIL',
      done: 'Simulation finished, %n checks.'
    }
  };
  function lang() {
    try {
      var l = window.MCT_LANG && window.MCT_LANG.resolved && window.MCT_LANG.resolved();
      if (l && L[l]) return l;
      var s = String((window.MCBE_LANG && window.MCBE_LANG.current) || localStorage.getItem('mcbeLang') || 'zh_CN');
      s = s.replace('-', '_');
      if (L[s]) return s;
      if (/^zh/i.test(s)) return /tw|hk|hant/i.test(s) ? 'zh_TW' : 'zh_CN';
    } catch (e) { }
    return 'en_US';
  }
  function t(k) {
    var row = L[lang()] || L.en_US;
    var v = row[k];
    if (v == null) v = L.zh_CN[k];
    return v == null ? k : v;
  }
  function tpl(k, pairs) {
    var s = t(k);
    for (var i = 0; i < pairs.length; i += 2) s = s.replace('%' + pairs[i], pairs[i + 1]);
    return s;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------------- 依赖：服务器档案 ---------------- */
  var CLIENT_VERS = ['1.21.0', '1.21.20', '1.21.30', '1.21.40', '1.21.50', '1.21.60', '1.21.70',
    '1.21.80', '1.21.90', '1.21.100', '1.26.0', '1.26.20', '1.26.40', '1.26.71'];
  /* 协议号只用于把 MOTD 填完整，数值取自各版本发布时的公开协议表；模拟器内部不拿它做判断 */
  var PROTOCOL = {
    '1.21.0': 685, '1.21.20': 712, '1.21.30': 729, '1.21.40': 748, '1.21.50': 766,
    '1.21.60': 776, '1.21.70': 786, '1.21.80': 800, '1.21.90': 818, '1.21.100': 827,
    '1.26.0': 840, '1.26.20': 848, '1.26.40': 856, '1.26.71': 866
  };

  function srvList() {
    try { return (window.MCTServer && window.MCTServer.list()) || []; } catch (e) { return []; }
  }
  /* 列表只给摘要（packs 是数量），体检要完整档案，走 detail() */
  function srvGet(id) {
    try {
      if (window.MCTServer && window.MCTServer.detail) {
        var d = window.MCTServer.detail(id);
        if (d) return d;
      }
    } catch (e) { }
    return srvList().filter(function (x) { return x.id === id; })[0] || null;
  }
  function srvPacks(s) { return (s && s.packs) || []; }
  function vnum(v) {
    var m = String(v || '').split('.');
    return [parseInt(m[0], 10) || 0, parseInt(m[1], 10) || 0, parseInt(m[2], 10) || 0];
  }
  function vcmp(a, b) {
    var x = vnum(a), y = vnum(b);
    for (var i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1; }
    return 0;
  }
  function kindOf(p) { return p && p.kind ? p.kind : 'beh'; }
  function fmtVer(v) { return Array.isArray(v) ? v.join('.') : String(v || '0.0.0'); }

  /* ---------------- RakNet：局域网广播包（客户端靠它看到名字） ---------------- */
  var MAGIC = [0x00, 0xff, 0xff, 0x00, 0xfe, 0xfe, 0xfe, 0xfe, 0xfd, 0xfd, 0xfd, 0xfd, 0x12, 0x34, 0x56, 0x78];

  function guidOf(s) {
    /* 用服务器 id 派生一个稳定的 64 位 GUID，模拟器每次结果一致 */
    var str = String((s && s.id) || 'mct'), h = 0n;
    for (var i = 0; i < str.length; i++) h = (h * 131n + BigInt(str.charCodeAt(i))) & 0xffffffffffffffffn;
    return h;
  }
  function motdOf(s, clientVer) {
    var ver = String(s.minClient || clientVer || '1.26.20');
    var port = parseInt(s.port, 10) || 19132;
    var online = (s.players || []).length;
    var mode = s.gamemode === 'creative' ? 'Creative' : (s.gamemode === 'adventure' ? 'Adventure' : ('survival' === s.gamemode ? 'Survival' : 'Survival'));
    return [
      'MCPE', String(s.name || ''), String(PROTOCOL[ver] || 0), ver,
      String(online), String(parseInt(s.maxPlayers, 10) || 0), String(guidOf(s)), String(s.level || 'Bedrock level'),
      mode, '1', String(port), String(port)
    ].join(';') + ';';
  }
  function writeU64(buf, off, v) {
    for (var i = 0; i < 8; i++) { buf[off + i] = Number((v >> BigInt(8 * i)) & 0xffn); }
  }
  function readU64(buf, off) {
    var v = 0n;
    for (var i = 7; i >= 0; i--) v = (v << 8n) | BigInt(buf[off + i]);
    return v;
  }
  /* 编码 UnconnectedPong（0x1c） */
  function encodePong(motd, guid) {
    var bytes = [];
    var push = function (n) { bytes.push(n & 0xff); };
    push(0x1c);
    var time = new Uint8Array(8); writeU64(time, 0, 0n); for (var i = 0; i < 8; i++) push(time[i]);
    var g = new Uint8Array(8); writeU64(g, 0, BigInt(guid)); for (var j = 0; j < 8; j++) push(g[j]);
    for (var m = 0; m < 16; m++) push(MAGIC[m]);
    var raw = new TextEncoder().encode(motd);
    var len = raw.length;
    push(len >> 8); push(len & 0xff);
    for (var k = 0; k < raw.length; k++) push(raw[k]);
    return bytes;
  }
  /* 解回来，验证「客户端那边看到的」和「服务端发出去的」一致 */
  function decodePong(bytes) {
    if (!bytes || bytes[0] !== 0x1c) return null;
    var magicOk = true;
    for (var m = 0; m < 16; m++) if (bytes[17 + m] !== MAGIC[m]) { magicOk = false; break; }
    var len = (bytes[33] << 8) | bytes[34];
    var seg = new Uint8Array(bytes.slice(35, 35 + len));
    var str = new TextDecoder().decode(seg);
    var parts = str.split(';');
    return {
      ok: magicOk, motd: str,
      edition: parts[0], name: parts[1], protocol: parts[2], version: parts[3],
      online: parts[4], max: parts[5], guid: String(readU64(bytes, 9)), level: parts[7], mode: parts[8], port: parts[10]
    };
  }

  /* ---------------- 检查项 ---------------- */
  function check(s, clientVer) {
    if (s && s.id) s = srvGet(s.id) || s;
    if (Array.isArray(s.packs)) s.packs = s.packs;
    var items = [];
    var push = function (level, text) { items.push({ level: level, text: text }); };

    /* 1. 服务端配置 */
    var port = parseInt(s.port, 10);
    if (!(port >= 1024 && port <= 65535)) {
      push('fail', tpl('propPort', ['s', esc(s.port)]) + ' — 1024–65535 之外，BDS 起不来。');
    } else {
      push('ok', tpl('propPort', ['s', port]) + ' — 在可绑定范围内。');
      var clash = null;
      try {
        if (window.MCTServer && window.MCTServer.portTaken) {
          var pt = window.MCTServer.portTaken(port, s.id);
          if (pt) clash = pt;
        }
      } catch (e0) { }
      if (clash) push('warn', '端口 ' + port + ' 已被另一个档案「' + esc(clash.name) + '」占用，两个服务端不能同时监听。');
    }
    var maxP = parseInt(s.maxPlayers, 10);
    if (!(maxP >= 1 && maxP <= 100)) {
      push('fail', tpl('propMax', ['s', esc(s.maxPlayers)]) + ' — 必须是 1–100。');
    } else {
      push('ok', tpl('propMax', ['s', maxP]));
    }
    var nm = String(s.name || '');
    if (!nm.trim()) push('fail', t('nameEmpty'));
    else if (nm.length > 32) push('warn', tpl('propName', ['s', esc(nm)]) + ' — 超过 32 字，客户端列表里会被截断。');
    else if (nm.indexOf(';') >= 0) push('fail', t('nameBad'));
    else push('ok', tpl('propName', ['s', esc(nm)]));

    /* 2. 附加包 / 世界清单 */
    var packs = srvPacks(s);
    var res = packs.filter(function (p) { return kindOf(p) === 'res' || kindOf(p) === 'mix'; });
    var beh = packs.filter(function (p) { return kindOf(p) === 'beh' || kindOf(p) === 'mix'; });
    var force = s.forcePacks;
    if (packs.length) {
      var seen = {}, dup = null;
      packs.forEach(function (p) {
        var u = String(p.uuid || '').toLowerCase();
        if (u && seen[u]) dup = p.uuid; else if (u) seen[u] = 1;
      });
      if (dup) push('fail', tpl('packUuidDup', ['s', esc(dup)]));
      packs.forEach(function (p) {
        var hasMan = (p.files || []).some(function (f) { return /(^|\/)manifest\.json$/i.test(f.p || ''); });
        if (!hasMan) push('fail', tpl('packNoManifest', ['s', esc(p.name)]));
        if (!Array.isArray(p.version) || p.version.length !== 3) {
          push('warn', tpl('packBadVer', ['s', esc(p.name)]));
        }
      });
      if (dup || packs.some(function (p) { return !(p.files || []).some(function (f) { return /(^|\/)manifest\.json$/i.test(f.p || ''); }); })) {
        /* 上面已经逐条记过失败原因，这里不再重复计数 */
      } else {
        push('ok', tpl('packResOk', ['r', String(res.length), 'b', String(beh.length)]));
      }
      var required = force !== false && res.length > 0;
      if (force !== false && !res.length) push('warn', t('texOnNoRes'));
      if (force === false && res.length) push('warn', t('texOffHasRes'));
      if (required) push('ok', 'texturepack-required=true，客户端进服会先下资源包。');
      /* 世界启用清单自洽：清单里的 UUID 都要能在包里找到 */
      var miss = [];
      beh.concat(res).forEach(function (p) {
        var u = String(p.uuid || '').toLowerCase();
        var found = packs.some(function (q) { return String(q.uuid || '').toLowerCase() === u; });
        if (u && !found) miss.push(u);
      });
      if (miss.length) push('fail', tpl('packRefMiss', ['s', esc(miss[0])]));
    } else {
      push('ok', t('packNone'));
      if (force !== false) push('warn', '强制安装开关开着，但没有资源包 —— 导出后 texturepack-required 会是 false。');
    }

    /* 3. 玩家权限档位 */
    (s.players || []).forEach(function (p) {
      var r = String(p.role || '');
      if (r !== 'op' && r !== 'member' && r !== 'visitor') {
        push('warn', tpl('roleBad', ['s', esc(p.name || p.xuid || '?'), 's', esc(r || '空')]));
      }
    });

    /* 4. 客户端版本 vs 最低版本 */
    var minC = String(s.minClient || '');
    if (!minC) {
      push('fail', '最低客户端版本没填 —— 老客户端会直接进服，遇到新方块容易崩。');
    } else if (vcmp(clientVer, minC) < 0) {
      push('fail', tpl('cliReject', ['s', clientVer, 's', minC]));
    } else {
      push('ok', tpl('cliPass', ['s', clientVer, 's', minC]));
    }

    /* 5. 名字与发现 */
    var localDup = null, reg = null;
    try {
      localDup = window.MCTServer && window.MCTServer.nameTaken ? window.MCTServer.nameTaken(nm, s.id) : null;
    } catch (e3) { }
    try {
      reg = window.MCTServer && window.MCTServer.regFind ? window.MCTServer.regFind(nm, true) : null;
    } catch (e4) { }
    if (localDup) push('fail', tpl('nameLocal', ['s', esc(localDup.name)]));
    if (reg) push('fail', tpl('nameReg', ['s', esc(nm), 's', esc(reg.owner || reg.name || '?')]));
    if (!localDup && !reg && nm.trim() && nm.indexOf(';') < 0 && nm.length <= 32) push('ok', t('nameOk'));

    /* 6. 局域网广播：编码后解回来 */
    var motd = motdOf(s, clientVer);
    var pong = encodePong(motd, guidOf(s));
    var back = decodePong(pong);
    if (!back || !back.ok) push('fail', '广播包编码校验失败（MAGIC 不对）。');
    else if (back.name !== String(s.name || '')) push('fail', '广播里解出来的是「' + esc(back.name) + '」，服务端名字是「' + esc(s.name) + '」—— 客户端列表会显示前面这段，后面的字段被吃掉。');
    else push('ok', '广播包能正确解出名字「' + esc(back.name) + '」、协议 ' + esc(back.protocol) + '、端口 ' + esc(back.port) + '。');

    return { items: items, motd: motd, decoded: back, pongSize: pong.length };
  }

  function verdictOf(items) {
    var fail = 0, warn = 0;
    items.forEach(function (x) { if (x.level === 'fail') fail++; else if (x.level === 'warn') warn++; });
    if (fail) return { level: 'fail', text: tpl('verdictFail', ['n', String(fail)]), fail: fail, warn: warn };
    if (warn) return { level: 'warn', text: tpl('verdictWarn', ['n', String(warn)]), fail: 0, warn: warn };
    return { level: 'ok', text: t('verdictOk'), fail: 0, warn: 0 };
  }

  /* ---------------- 面板 ---------------- */
  var CSS = '' +
    '*{box-sizing:border-box}' +
    '.bmask{position:fixed;inset:0;z-index:2147483070;background:var(--bg,#0b0f15);display:none;' +
    'flex-direction:column;color:var(--fg,#e8edf5);font:13px/1.55 system-ui,-apple-system,sans-serif}' +
    '.bmask.on{display:flex}' +
    '.bhead{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:11px 12px;' +
    'padding-top:calc(11px + env(safe-area-inset-top,0px));border-bottom:1px solid var(--line,#2c3340);background:var(--modalbg,#161d27)}' +
    '.bhead b{font-size:14px}.bhead .tag{font:11px/1 ui-monospace,Menlo,monospace;padding:3px 7px;border-radius:6px;' +
    'background:rgba(31,194,172,.16);color:var(--dir,#9dc0ff);border:1px solid rgba(31,194,172,.32)}' +
    '.bhead .sp{flex:1 1 auto}' +
    '.bhead button{border:1px solid var(--line,#2c3340);background:transparent;color:var(--fg2,#c7d0dd);border-radius:8px;' +
    'padding:7px 12px;font:12px/1 system-ui;cursor:pointer}' +
    '.bbody{flex:1 1 auto;overflow:auto;-webkit-overflow-scrolling:touch;padding:12px 12px 28px;max-width:860px;margin:0 auto;width:100%}' +
    '.card{border:1px solid var(--line,#2c3340);border-radius:12px;background:var(--panel3,#121821);padding:12px;margin:0 0 10px}' +
    '.card h3{margin:0 0 8px;font-size:14.5px}' +
    '.fld{display:flex;align-items:center;gap:10px;padding:7px 0}' +
    '.fld label{flex:0 0 104px;color:var(--fg2,#c7d0dd);font-size:12.5px}' +
    '.fld select{flex:1 1 auto;min-width:0;border:1px solid var(--line,#2c3340);background:var(--modalbg,#161d27);color:inherit;' +
    'border-radius:8px;padding:8px 10px;font:12.5px/1.3 system-ui;outline:0}' +
    '.btn{border:1px solid var(--line,#2c3340);background:var(--modalbg,#161d27);color:var(--fg2,#c7d0dd);border-radius:9px;padding:9px 13px;' +
    'font:12.5px/1 system-ui;cursor:pointer}.btn.pri{border-color:var(--primary,#2f7df6);background:var(--primary,#2f7df6);color:#fff;font-weight:600}' +
    '.btn.ok{border-color:#2f8f6a;background:rgba(47,143,106,.18);color:var(--oktx,#8fe0bb)}' +
    '.btn:active{transform:scale(.98)}' +
    '.note{color:var(--fg2,#93a0b4);font-size:12px;line-height:1.65;margin:8px 0 0}' +
    '.verdict{border-radius:12px;padding:12px;margin:0 0 10px;font-size:13px;border:1px solid}' +
    '.verdict.ok{border-color:#2f8f6a;background:rgba(47,143,106,.14);color:var(--oktx,#9fe6c4)}' +
    '.verdict.warn{border-color:#a9822f;background:rgba(169,130,47,.14);color:var(--tiptx,#f0d493)}' +
    '.verdict.fail{border-color:#8a3b3b;background:rgba(138,59,59,.16);color:var(--errtx,#ffb0b0)}' +
    '.verdict b{display:block;font-size:13.5px;margin-bottom:4px}' +
    '.item{display:flex;gap:8px;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.05);font-size:12.5px;line-height:1.6}' +
    '.item:last-child{border-bottom:0}' +
    '.item .mk{flex:0 0 auto;font:11px/1 ui-monospace,Menlo,monospace;padding:3px 6px;border-radius:5px;height:18px}' +
    '.item.ok .mk{background:rgba(47,143,106,.2);color:#8fe0bb;border:1px solid rgba(47,143,106,.4)}' +
    '.item.warn .mk{background:rgba(169,130,47,.2);color:#f0d493;border:1px solid rgba(169,130,47,.4)}' +
    '.item.fail .mk{background:rgba(138,59,59,.22);color:#ffb0b0;border:1px solid rgba(138,59,59,.45)}' +
    '.sec{color:var(--muted2,#7f8ea4);font-size:11.5px;letter-spacing:.4px;margin:12px 0 4px;text-transform:uppercase}' +
    '.motd{font:12px/1.7 ui-monospace,Menlo,Consolas,monospace;background:var(--code,#0d131b);border:1px solid var(--line,#2c3340);' +
    'border-radius:10px;padding:10px;word-break:break-all;color:var(--fg2,#a8b3c4)}' +
    '.motd em{color:#7fd0a8;font-style:normal}' +
    '.kv{display:grid;grid-template-columns:88px 1fr;gap:4px 10px;font-size:12.5px;margin:8px 0 0}' +
    '.kv i{color:var(--muted2,#7f8ea4);font-style:normal}' +
    '.toast{position:fixed;left:50%;bottom:96px;transform:translateX(-50%);background:var(--primary,#2f7df6);color:#fff;' +
    'padding:9px 14px;border-radius:10px;font:12.5px/1.4 system-ui;opacity:0;pointer-events:none;transition:opacity .18s;' +
    'max-width:82vw;text-align:center;z-index:5}.toast.on{opacity:1}.toast.bad{background:#c0392b}' +
    '.empty{border:1px dashed #3a4353;border-radius:12px;padding:18px 14px;text-align:center;color:var(--fg2,#93a0b4)}' +
    '@media(max-width:600px){.fld label{flex:0 0 92px}}';

  root.innerHTML = '<style>' + CSS + '</style>' +
    '<div class="bmask" id="bmask">' +
    '<div class="bhead"><b id="btitle"></b><span class="tag" id="btag">bds</span><span class="sp"></span>' +
    '<button id="bx" type="button"></button></div>' +
    '<div class="bbody" id="bbody"></div>' +
    '<div class="toast" id="btoast"></div>' +
    '</div>';

  var $r = function (id) { return root.getElementById(id); };
  var mask = $r('bmask'), body = $r('bbody'), toastEl = $r('btoast');
  var curSrv = '', curCli = '1.26.20', last = null;

  function toast(msg, bad) {
    toastEl.textContent = msg;
    toastEl.className = 'toast on' + (bad ? ' bad' : '');
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(function () { toastEl.className = 'toast'; }, 2400);
  }

  function paint() {
    $r('btitle').textContent = t('title');
    $r('bx').textContent = t('close');
    var list = srvList();
    if (!list.length) {
      body.innerHTML = '<div class="empty"><b>' + esc(t('title')) + '</b><p>' + esc(t('noSrv')) + '</p></div>';
      return;
    }
    if (!curSrv || !list.some(function (x) { return x.id === curSrv; })) curSrv = list[0].id;
    var s = srvGet(curSrv) || list[0];

    var html = '<div class="card">' +
      '<p class="note" style="margin:0 0 10px">' + esc(t('intro')) + '</p>' +
      '<div class="fld"><label>' + esc(t('pickSrv')) + '</label><select id="bSrv">' +
      list.map(function (o) {
        return '<option value="' + esc(o.id) + '"' + (o.id === curSrv ? ' selected' : '') + '>' + esc(o.name) + ' · ' + esc(o.port) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="fld"><label>' + esc(t('pickCli')) + '</label><select id="bCli">' +
      CLIENT_VERS.map(function (v) { return '<option value="' + v + '"' + (v === curCli ? ' selected' : '') + '>' + v + '</option>'; }).join('') +
      '</select></div>' +
      '<div style="display:flex;gap:8px;margin-top:10px">' +
      '<button class="btn pri" id="bRun" type="button" style="flex:1 1 auto">' + esc(t(last ? 'rerun' : 'run')) + '</button>' +
      '<button class="btn ok" id="bExp" type="button"' + (last ? '' : ' disabled') + '>' + esc(t('export')) + '</button>' +
      '</div></div>';

    if (!last) html += '<div class="empty" style="margin-top:2px">' + esc(t('run')) + ' →</div>';
    if (last) {
      var v = last.verdict;
      html += '<div class="verdict ' + v.level + '"><b>' +
        (v.level === 'ok' ? '✓ ' : (v.level === 'warn' ? '! ' : '✕ ')) + esc(v.text) + '</b>' +
        '<span style="opacity:.85">' + esc(tpl('done', ['n', String(last.items.length)])) + '</span></div>';

      var groups = { prop: [], pack: [], cli: [], name: [] };
      last.items.forEach(function (it) { (groups[it.group] || groups.prop).push(it); });
      var order = [['prop', t('secProp')], ['pack', t('secPack')], ['cli', t('secCli')], ['name', t('secName')]];
      order.forEach(function (g) {
        if (!groups[g[0]].length) return;
        html += '<div class="card"><div class="sec">' + esc(g[1]) + '</div>' +
          groups[g[0]].map(function (it) {
            var mk = it.level === 'ok' ? t('okMark') : (it.level === 'warn' ? t('warnMark') : t('failMark'));
            return '<div class="item ' + it.level + '"><span class="mk">' + esc(mk) + '</span><div>' + it.text + '</div></div>';
          }).join('') + '</div>';
      });

      var d = last.decoded || {};
      html += '<div class="card"><div class="sec">' + esc(t('motdTitle')) + '</div>' +
        '<div class="motd" id="bMotd">' + esc(last.motd).replace(/;/g, '<em>;</em>') + '</div>' +
        '<div class="kv"><i>name</i><span>' + esc(d.name) + '</span>' +
        '<i>protocol</i><span>' + esc(d.protocol) + '</span>' +
        '<i>version</i><span>' + esc(d.version) + '</span>' +
        '<i>players</i><span>' + esc(d.online) + ' / ' + esc(d.max) + '</span>' +
        '<i>level</i><span>' + esc(d.level) + '</span>' +
        '<i>port</i><span>' + esc(d.port) + '</span>' +
        '<i>packet</i><span>' + last.pongSize + ' B</span></div>' +
        '<p class="note">' + esc(t('motdHint')) + '</p></div>';
    }
    body.innerHTML = html;

    var sel1 = $r('bSrv'), sel2 = $r('bCli');
    if (sel1) sel1.addEventListener('change', function () { curSrv = sel1.value; last = null; paint(); });
    if (sel2) sel2.addEventListener('change', function () { curCli = sel2.value; });
    var run = $r('bRun');
    if (run) run.addEventListener('click', function () { runCheck(s); });
    var exp = $r('bExp');
    if (exp) exp.addEventListener('click', function () { exportReport(s); });
  }

  function runCheck(s0) {
    var s = srvGet(s0.id) || s0;
    var raw = check(s, curCli);
    var items = [];
    /* 打上分组，渲染时按组排 */
    var groupOf = function (i) {
      if (i < 3) return 'prop';
      if (i < 3 + 3) return 'pack';
      return 'cli';
    };
    /* 逐条重算分组更稳：按生成顺序匹配关键前缀 */
    raw.items.forEach(function (it) {
      var g = 'prop';
      if (/^资源包|^没有附加包|^强制|^有资源包|^开着「强制|^世界清单|^有两个|^「.*manifest|^「.*版本号|^强制安装|^texturepack-required/.test(it.text)) g = 'pack';
      else if (/^模拟客户端|^最低客户端|^玩家「/.test(it.text)) g = 'cli';
      else if (/^名字|^本机已有|^公共名录|^广播/.test(it.text)) g = 'name';
      items.push({ level: it.level, text: it.text, group: g });
    });
    last = {
      at: Date.now(), srv: { id: s.id, name: s.name, port: s.port, minClient: s.minClient },
      client: curCli, items: items, verdict: verdictOf(items), motd: raw.motd,
      decoded: raw.decoded, pongSize: raw.pongSize
    };
    paint();
  }

  function reportJSON() {
    if (!last) return null;
    return {
      tool: 'MC工具箱 BDS 模拟器', version: (window.MCT_APP_VER || ''),
      generatedAt: new Date(last.at).toISOString(),
      server: last.srv, simulatedClient: last.client,
      verdict: { level: last.verdict.level, fail: last.verdict.fail, warn: last.verdict.warn },
      checks: last.items, lan: { motd: last.motd, decoded: last.decoded, packetBytes: last.pongSize }
    };
  }

  function exportReport(s) {
    var data = reportJSON();
    if (!data) { toast(t('run'), true); return; }
    var name = (String(s.name || 'server').replace(/[\\/:*?"<>|]/g, '-')) + '-bds-check.json';
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 4000);
    toast(tpl('exported', ['s', name]));
  }

  function open(id) {
    if (typeof id === 'string' && id) curSrv = id;
    clearTimeout(toastEl._t); toastEl.className = 'toast';
    if (window.MCTServer && window.MCTServer.close) { try { window.MCTServer.close(); } catch (e) { } }
    mask.classList.add('on');
    document.body.appendChild(host);
    last = null;
    paint();
    return null;
  }
  function close() { mask.classList.remove('on'); }

  $r('bx').addEventListener('click', close);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && mask.classList.contains('on')) close();
  });

  window.MCTBdsSim = {
    version: '1.0.0',
    open: open, close: close,
    /* 供脚本和测试直接调用 */
    check: function (id, clientVer) {
      var s = srvGet(id);
      if (!s) return null;
      return check(s, clientVer || '1.26.20');
    },
    motd: function (id, clientVer) {
      var s = srvGet(id);
      if (!s) return null;
      var m = motdOf(s, clientVer || '1.26.20');
      return { motd: m, decoded: decodePong(encodePong(m, guidOf(s))), bytes: encodePong(m, guidOf(s)).length };
    },
    report: reportJSON
  };

  try {
    if (window.MCTConsole && window.MCTConsole.register) {
      window.MCTConsole.register('bdssim', {
        name: ['BDS 模拟器', 'BDS 模擬器', 'BDS simulator'],
        group: 'tools',
        open: function () { return open(); },
        probe: function () { return mask.classList.contains('on'); }
      });
    }
  } catch (e) { }

  document.body.appendChild(host);
})();
