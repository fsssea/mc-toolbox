/* MC工具箱 · 存档互转 / Chunker 引擎按需下载 (MC Toolbox · world converter, engine on demand)

   1.3.0 起不再把 98 MB 的 chunker 文件夹打进安装包：第一次点「存档互转」时才把
   对应架构的 Java 运行时 + Chunker CLI 下载到应用私有目录（校验 SHA-256、解压、记就绪），
   用完还能一键删掉把这 100 MB 收回来。

   (Since 1.3.0 the 98 MB chunker folder is no longer bundled: the first time world conversion
   is opened, the matching runtime and the Chunker CLI are downloaded into the app's private
   directory, verified by SHA-256, unpacked and marked ready. A single tap frees that space again.) */
(function () {
  'use strict';

  /* ---------------- 引擎文件清单（仓库 / 镜像 / 大小 / SHA-256） ---------------- */
  var REPO = 'https://raw.githubusercontent.com/fsssea/mc-toolbox/main/';
  var SRC = {
    'cli.jar': {
      size: 31883497,
      sha: '63148e587f5ee5a2ca7ebae1079b235c82ae4d1eff8f7a8a8a3398332513dda6',
      urls: [
        'https://aka.doubaocdn.com/s/PQ71eqG9Sb',
        REPO + 'android/chunker/cli.jar'
      ]
    },
    'arm32.zip': {
      size: 43119075,
      sha: '46e1782011fad64b2adf905892aacd114a05c6c7398a0d0641f7dadad8f3a5f1',
      urls: [
        'https://aka.doubaocdn.com/s/vEgZpl5o6E',
        REPO + 'chunker-dist/arm32.zip'
      ]
    },
    'arm64.zip': {
      size: 28443208,
      sha: 'a74053893a524e79ee38cd2ad897b0b0b212c3ad2f1b7a89e2325a3b8d7dc5aa',
      urls: [
        'https://aka.doubaocdn.com/s/wod3i8Gjeh',
        REPO + 'chunker-dist/arm64.zip'
      ]
    }
  };

  var TARGETS = [
    ['JAVA_1_21_11', 'Java 1.21.11'],
    ['JAVA_1_21_4', 'Java 1.21.4'],
    ['JAVA_1_20_6', 'Java 1.20.6'],
    ['JAVA_1_19_2', 'Java 1.19.2'],
    ['JAVA_1_16_5', 'Java 1.16.5'],
    ['BEDROCK_1_26_50', '基岩版 1.26.50'],
    ['BEDROCK_1_21_130', '基岩版 1.21.130'],
    ['BEDROCK_1_21_50', '基岩版 1.21.50']
  ];

  var host = document.createElement('div');
  host.id = 'mctChunkHost';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  /* ---------------- 文案 ---------------- */
  var L = {
    zh_CN: {
      title: '存档互转 · Chunker', tag: 'chunker', close: '关闭',
      intro: '基岩版 ⇄ Java 版完整地形转换（方块、方块实体；实体和玩家背包不迁移）。引擎不再随包发布，第一次用要联网下载一次。',
      secEngine: '转换引擎',
      stateReady: '已就绪：转换可以离线跑了',
      stateMissing: '还没下载：本版本不再内置引擎，需要一次联网下载',
      statePacked: '引擎包已下载，还没解压（点「解压并启用」）',
      stateDl: '正在下载：%s',
      stateVerify: '正在校验文件…',
      stateExtract: '正在解压运行时…',
      stateError: '出错了：%s',
      sizeNeed: '需要下载 %s（%s 运行时 + 转换程序），解压后约占 %s',
      sizeUsed: '当前占用 %s',
      download: '下载引擎', resume: '继续下载', cancel: '取消', remove: '删除引擎（腾空间）',
      unpack: '解压并启用', retry: '换源重试',
      speed: '%s / %s · %s',
      engineHint: '下载一次长期有效；换手机、清数据、卸载重装要重新下一次。用完可以删，删了不影响别的功能。',
      srcHint: '下载源：官方仓库 GitHub + 加速镜像，任何一个能用就继续。',
      secConv: '开始转换',
      pick: '选择存档', noFile: '还没选文件',
      target: '目标格式', start: '开始转换', stop: '取消转换',
      fileHint: '输入 .mcworld / .mctemplate / .zip；单个文件建议不超过 60 MB（要整文件读进内存再交给引擎）。',
      logTitle: '转换日志',
      save: '保存到「下载」', saved: '已保存到 %s',
      unsupported: '当前这端跑不了转换引擎',
      unsupportedWhy: 'Chunker 是 Java 程序，网页版跑不了；转换请用安卓版（引擎按需下载）或桌面完整版（引擎随包）。',
      deskOk: '已就绪：桌面完整版自带 x64 原生引擎，可以直接转',
      deskMissing: '这台机器上没找到引擎：装的是精简包或者文件被删了',
      deskHint: '桌面版不联网下载，完整安装包里带着 x64 原生 CLI（约 173 MB）；换精简包就会缺引擎。',
      manual: '想手动备一份的话，这三个文件就是引擎本体：',
      ready: '准备中…', done: '转换完成',
      errBig: '这个文件 %s，太大了。先拆小或换安卓本机文件管理器压缩一下再试。',
      errNoBridge: '没找到安卓桥，本端不能转换。',
      errWrite: '写入临时文件失败：%s',
      errStart: '启动转换失败：%s',
      errMissing: '转换引擎还没下载，先点上面的「下载引擎」。',
      okDl: '引擎下载完成，可以开始转换了。'
    },
    zh_TW: {
      title: '存檔互轉 · Chunker', tag: 'chunker', close: '關閉',
      intro: '基岩版 ⇄ Java 版完整地形轉換（方塊、方塊實體；實體和玩家背包不遷移）。引擎不再隨包發布，第一次用要連網下載一次。',
      secEngine: '轉換引擎',
      stateReady: '已就緒：轉換可以離線跑了',
      stateMissing: '還沒下載：本版本不再內建引擎，需要一次連網下載',
      statePacked: '引擎包已下載，還沒解壓（點「解壓並啟用」）',
      stateDl: '正在下載：%s',
      stateVerify: '正在校驗檔案…',
      stateExtract: '正在解壓執行環境…',
      stateError: '出錯了：%s',
      sizeNeed: '需要下載 %s（%s 執行環境 + 轉換程式），解壓後約佔 %s',
      sizeUsed: '目前佔用 %s',
      download: '下載引擎', resume: '繼續下載', cancel: '取消', remove: '刪除引擎（騰空間）',
      unpack: '解壓並啟用', retry: '換來源重試',
      speed: '%s / %s · %s',
      engineHint: '下載一次長期有效；換手機、清資料、卸載重裝要重新下一次。用完可以刪，刪了不影響別的功​​能。',
      srcHint: '下載來源：官方倉庫 GitHub + 加速鏡像，任何一個能用就繼續。',
      secConv: '開始轉換',
      pick: '選擇存檔', noFile: '還沒選檔案',
      target: '目標格式', start: '開始轉換', stop: '取消轉換',
      fileHint: '輸入 .mcworld / .mctemplate / .zip；單一檔案建議不超過 60 MB。',
      logTitle: '轉換日誌',
      save: '儲存到「下載」', saved: '已儲存到 %s',
      unsupported: '目前這端跑不了轉換引擎',
      unsupportedWhy: 'Chunker 是 Java 程式，網頁版跑不了；轉換請用安卓版（引擎按需下載）或桌面完整版（引擎隨包）。',
      deskOk: '已就緒：桌面完整版自帶 x64 原生引擎，可以直接轉',
      deskMissing: '這台機器上沒找到引擎：裝的是精簡包或檔案被刪了',
      deskHint: '桌面版不連網下載，完整安裝包裡帶著 x64 原生 CLI（約 173 MB）；換精簡包就會缺引擎。',
      manual: '想手動備一份的話，這三個檔案就是引擎本體：',
      ready: '準備中…', done: '轉換完成',
      errBig: '這個檔案 %s，太大了。先拆小再試。',
      errNoBridge: '沒找到安卓橋，本端不能轉換。',
      errWrite: '寫入暫存檔失敗：%s',
      errStart: '啟動轉換失敗：%s',
      errMissing: '轉換引擎還沒下載，先點上面的「下載引擎」。',
      okDl: '引擎下載完成，可以開始轉換了。'
    },
    en_US: {
      title: 'World converter · Chunker', tag: 'chunker', close: 'Close',
      intro: 'Full terrain conversion Bedrock ⇄ Java (blocks and block entities; entities and inventories are not migrated). The engine is no longer bundled; the first use downloads it once.',
      secEngine: 'Converter engine',
      stateReady: 'Ready: conversion works offline now',
      stateMissing: 'Not downloaded: this build no longer bundles the engine',
      statePacked: 'Engine files downloaded but not unpacked yet',
      stateDl: 'Downloading: %s',
      stateVerify: 'Verifying files…',
      stateExtract: 'Unpacking runtime…',
      stateError: 'Something failed: %s',
      sizeNeed: 'Needs %s (runtime + CLI), about %s once unpacked',
      sizeUsed: 'Currently using %s',
      download: 'Download engine', resume: 'Resume', cancel: 'Cancel', remove: 'Delete engine (free space)',
      unpack: 'Unpack and enable', retry: 'Retry with another source',
      speed: '%s / %s · %s',
      engineHint: 'One download lasts; a new phone, cleared data or a reinstall needs it again. Delete it any time — other features are unaffected.',
      srcHint: 'Sources: official GitHub repo plus an accelerator mirror; whichever answers first is used.',
      secConv: 'Convert a world',
      pick: 'Pick a world', noFile: 'No file chosen',
      target: 'Target format', start: 'Start conversion', stop: 'Cancel conversion',
      fileHint: 'Input .mcworld / .mctemplate / .zip; keep single files under 60 MB.',
      logTitle: 'Log',
      save: 'Save to Downloads', saved: 'Saved to %s',
      unsupported: 'This platform cannot run the engine',
      unsupportedWhy: 'Chunker is a Java program and cannot run in the browser; use the Android build (engine downloaded on demand) or the full desktop build (engine bundled).',
      deskOk: 'Ready: the full desktop build ships the native x64 engine',
      deskMissing: 'No engine on this machine: slim build or files removed',
      deskHint: 'The desktop build does not download anything; the full installer carries the native x64 CLI (about 173 MB).',
      manual: 'If you want a copy, these three files are the engine:',
      ready: 'Preparing…', done: 'Conversion finished',
      errBig: 'This file is %s — too big for the converter. Split it first.',
      errNoBridge: 'Android bridge not found; this platform cannot convert.',
      errWrite: 'Writing the temp file failed: %s',
      errStart: 'Starting the conversion failed: %s',
      errMissing: 'The engine is not downloaded yet — tap “Download engine” first.',
      okDl: 'Engine ready, conversion can start.'
    }
  };

  function lang() {
    var l = '';
    try { l = (window.MCTPrefs && window.MCTPrefs.get && window.MCTPrefs.get('lang')) || localStorage.getItem('mct.lang') || ''; } catch (e) { }
    l = String(l || '').replace('-', '_');
    if (L[l]) return l;
    if (/^zh/i.test(l)) return /TW|HK|Hant/i.test(l) ? 'zh_TW' : 'zh_CN';
    if (/^en/i.test(l)) return 'en_US';
    try {
      var nav = String(navigator.language || '');
      if (/^zh/i.test(nav)) return /TW|HK|Hant/i.test(nav) ? 'zh_TW' : 'zh_CN';
    } catch (e) { }
    return 'zh_CN';
  }
  function t(k) {
    var d = L[lang()] || L.zh_CN;
    return d[k] != null ? d[k] : (L.zh_CN[k] != null ? L.zh_CN[k] : k);
  }
  function fmt(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(0) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
    return (n / 1073741824).toFixed(2) + ' GB';
  }

  /* ---------------- 样式 ---------------- */
  var CSS = '' +
    '*{box-sizing:border-box}' +
    '.cmask{position:fixed;inset:0;z-index:2147483071;background:var(--bg,#0b0f15);display:none;' +
    'flex-direction:column;color:var(--fg,#e8edf5);font:13px/1.55 system-ui,-apple-system,sans-serif}' +
    '.cmask.on{display:flex}' +
    '.chead{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:11px 12px;' +
    'padding-top:calc(11px + env(safe-area-inset-top,0px));border-bottom:1px solid var(--line,#2c3340);background:var(--modalbg,#161d27)}' +
    '.chead b{font-size:14px}.chead .tag{font:11px/1 ui-monospace,Menlo,monospace;padding:3px 7px;border-radius:6px;' +
    'background:rgba(31,194,172,.16);color:var(--dir,#9dc0ff);border:1px solid rgba(31,194,172,.32)}' +
    '.chead .sp{flex:1 1 auto}' +
    '.chead button{border:1px solid var(--line,#2c3340);background:transparent;color:var(--fg2,#c7d0dd);border-radius:8px;' +
    'padding:7px 12px;font:12px/1 system-ui;cursor:pointer}' +
    '.cbody{flex:1 1 auto;overflow:auto;-webkit-overflow-scrolling:touch;padding:12px 12px 28px;max-width:860px;margin:0 auto;width:100%}' +
    '.card{border:1px solid var(--line,#2c3340);border-radius:12px;background:var(--panel3,#121821);padding:12px;margin:0 0 10px}' +
    '.card h3{margin:0 0 8px;font-size:14.5px}' +
    '.st{border-radius:10px;padding:10px 12px;font-size:12.5px;line-height:1.6;border:1px solid var(--line,#2c3340);background:var(--code,#0d131b);margin:0 0 8px}' +
    '.st.ok{border-color:#2f8f6a;background:rgba(47,143,106,.13);color:var(--oktx,#9fe6c4)}' +
    '.st.bad{border-color:#8a3b3b;background:rgba(138,59,59,.14);color:var(--errtx,#ffb0b0)}' +
    '.st.warn{border-color:#a9822f;background:rgba(169,130,47,.13);color:var(--tiptx,#f0d493)}' +
    '.prog{height:8px;border-radius:6px;background:var(--code,#0b1119);border:1px solid var(--line,#2c3340);overflow:hidden;margin:6px 0 4px}' +
    '.prog i{display:block;height:100%;width:0;background:linear-gradient(90deg,var(--primary,#2f7df6),#4dd0a7);transition:width .25s}' +
    '.row{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}' +
    '.btn{border:1px solid var(--line,#2c3340);background:var(--modalbg,#161d27);color:var(--fg2,#c7d0dd);border-radius:9px;padding:9px 13px;' +
    'font:12.5px/1 system-ui;cursor:pointer}.btn.pri{border-color:var(--primary,#2f7df6);background:var(--primary,#2f7df6);color:#fff;font-weight:600}' +
    '.btn.ok{border-color:#2f8f6a;background:rgba(47,143,106,.18);color:#8fe0bb}' +
    '.btn:disabled{opacity:.45}' +
    '.note{color:var(--fg2,#93a0b4);font-size:12px;line-height:1.65;margin:8px 0 0}' +
    '.kv{display:grid;grid-template-columns:92px 1fr;gap:4px 10px;font-size:12.5px;margin:6px 0 0}' +
    '.kv i{color:var(--muted2,#7f8ea4);font-style:normal}' +
    '.kv span{word-break:break-all}' +
    '.fld{display:flex;align-items:center;gap:10px;padding:7px 0}' +
    '.fld label{flex:0 0 92px;color:var(--fg2,#c7d0dd);font-size:12.5px}' +
    '.fld select{flex:1 1 auto;min-width:0;border:1px solid var(--line,#2c3340);background:var(--modalbg,#161d27);color:inherit;' +
    'border-radius:8px;padding:8px 10px;font:12.5px/1.3 system-ui;outline:0}' +
    '.log{font:11.5px/1.6 ui-monospace,Menlo,Consolas,monospace;background:var(--code,#0b1119);border:1px solid var(--line,#2c3340);' +
    'border-radius:10px;padding:9px;height:32vh;overflow:auto;white-space:pre-wrap;color:var(--fg2,#a8b3c4);margin:8px 0 0}' +
    '.toast{position:fixed;left:50%;bottom:96px;transform:translateX(-50%);background:var(--primary,#2f7df6);color:#fff;' +
    'padding:9px 14px;border-radius:10px;font:12.5px/1.4 system-ui;opacity:0;pointer-events:none;transition:opacity .18s;' +
    'max-width:82vw;text-align:center;z-index:5}.toast.on{opacity:1}.toast.bad{background:#c0392b}' +
    '.lnk{color:var(--dir,#9dc0ff);text-decoration:none;word-break:break-all}';

  root.innerHTML = '<style>' + CSS + '</style>' +
    '<div class="cmask" id="cmask">' +
    '<div class="chead"><b id="ctitle"></b><span class="tag" id="ctag">chunker</span><span class="sp"></span>' +
    '<button id="cx" type="button"></button></div>' +
    '<div class="cbody" id="cbody"></div>' +
    '<div class="toast" id="ctoast"></div>' +
    '</div>';

  var $r = function (id) { return root.getElementById(id); };
  var mask = $r('cmask'), body = $r('cbody'), toastEl = $r('ctoast');
  var S = { plat: 'android', info: null, poll: 0, file: null, task: '', conv: '', log: '', busy: false, lastDone: 0, lastTs: 0, speed: 0 };

  function toast(msg, bad) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.className = 'toast on' + (bad ? ' bad' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toastEl.className = 'toast'; }, 2600);
  }

  function bridge() {
    return (window.AndroidBridge && window.AndroidBridge.chunkerInfo) ? window.AndroidBridge : null;
  }
  function platform() {
    if (bridge()) return 'android';
    if (window.McDesktop && window.McDesktop.chunkerConvert) return 'desktop';
    return 'none';
  }
  function readInfo() {
    var b = bridge();
    if (!b) return null;
    try { return JSON.parse(b.chunkerInfo()); } catch (e) { return { supported: false, error: String(e) }; }
  }

  function needed() {
    var info = S.info || {};
    var abi = info.abi === 'arm64-v8a' ? 'arm64' : 'arm32';
    var list = ['cli.jar', abi + '.zip'];
    var total = 0;
    for (var i = 0; i < list.length; i++) total += SRC[list[i]].size;
    return { abi: abi, files: list, total: total };
  }

  /* ---------------- 渲染 ---------------- */
  function paint() {
    if (!mask.classList.contains('on')) return;
    $r('ctitle').textContent = t('title');
    $r('cx').textContent = t('close');
    var info = S.info;
    var html = '';

    html += '<p class="note" style="margin-top:0">' + t('intro') + '</p>';

    if (S.plat === 'desktop') {
      var ok = !!(info && info.supported);
      html += '<div class="card"><h3>' + t('secEngine') + '</h3>';
      html += '<div class="st ' + (ok ? 'ok' : 'bad') + '">' + esc(ok ? t('deskOk') : t('deskMissing')) + '</div>';
      html += '<div class="kv"><i>ABI</i><span>x64（桌面原生）</span><i>引擎版本</i><span>' +
        esc((info && info.version) || '1.21.0') + ' · Chunker CLI (MIT)</span></div>';
      html += '<p class="note">' + t('deskHint') + '</p></div>';
      html += convCard(!ok);
      body.innerHTML = html;
      wire();
      return;
    }

    /* --- 引擎卡 --- */
    html += '<div class="card"><h3>' + t('secEngine') + '</h3>';
    if (!info || !info.supported) {
      html += '<div class="st bad">' + t('unsupported') + '<br><span style="opacity:.85">' + t('unsupportedWhy') + '</span></div>';
      html += '<p class="note">' + t('manual') + '</p><div class="kv">';
      for (var k in SRC) {
        html += '<i>' + k + '</i><span><a class="lnk" target="_blank" rel="noopener" href="' + SRC[k].urls[SRC[k].urls.length - 1] + '">' +
          fmt(SRC[k].size) + '</a> · sha256 ' + SRC[k].sha.slice(0, 16) + '…</span>';
      }
      html += '</div></div>';
      html += convCard(true);
      body.innerHTML = html;
      wire();
      return;
    }

    var need = needed();
    var st = info.dl || 'idle';
    var ready = !!info.ready || !!info.installed;
    var cls = ready ? 'ok' : (st === 'error' ? 'bad' : (st === 'download' || st === 'conn' || st === 'verify' || st === 'extract' ? 'warn' : ''));
    var line;
    if (ready) line = t('stateReady');
    else if (st === 'error') line = t('stateError').replace('%s', info.error || '?');
    else if (st === 'download') line = t('stateDl').replace('%s', info.note || need.abi);
    else if (st === 'conn') line = t('stateDl').replace('%s', info.note || need.abi);
    else if (st === 'verify') line = t('stateVerify');
    else if (st === 'extract') line = t('stateExtract');
    else if (info.hasJar && info.hasRuntime) line = t('statePacked');
    else line = t('stateMissing');

    html += '<div class="st ' + cls + '">' + esc(line) + '</div>';

    var busy = st === 'conn' || st === 'download' || st === 'verify' || st === 'extract';
    if (busy) {
      var pct = info.total > 0 ? Math.min(100, Math.round((info.done / info.total) * 100)) : 0;
      // 速度：按两次轮询的增量算，平滑一下
      var now = Date.now();
      if (S.lastTs && info.done > S.lastDone) {
        var inst = (info.done - S.lastDone) / Math.max(0.2, (now - S.lastTs) / 1000);
        S.speed = S.speed ? (S.speed * 0.6 + inst * 0.4) : inst;
      }
      S.lastDone = info.done; S.lastTs = now;
      html += '<div class="prog"><i style="width:' + pct + '%"></i></div>';
      html += '<p class="note">' + fmt(info.done) + ' / ' + fmt(info.total)
        + (S.speed > 0 ? ' · ' + fmt(S.speed) + '/s' : '') + '</p>';
    } else if (!ready) {
      html += '<p class="note">' + t('sizeNeed').replace('%s', fmt(need.total)).replace('%s', need.abi)
        .replace('%s', '≈' + fmt(need.total + 30000000)) + '</p>';
    }

    html += '<div class="kv"><i>ABI</i><span>' + esc(info.abi || '?') + '</span>' +
      '<i>引擎版本</i><span>' + esc(info.version || '1.21.0') + ' · Chunker CLI (MIT)</span>' +
      (info.used ? '<i>占用</i><span>' + t('sizeUsed').replace('%s', fmt(info.used)) + '</span>' : '') +
      '</div>';

    html += '<div class="row">';
    if (busy) {
      html += '<button class="btn" data-a="cancel">' + t('cancel') + '</button>';
    } else if (ready) {
      html += '<button class="btn" data-a="remove">' + t('remove') + '</button>';
    } else if (info.hasJar && info.hasRuntime) {
      html += '<button class="btn pri" data-a="unpack">' + t('unpack') + '</button>';
    } else {
      html += '<button class="btn pri" data-a="download">' + (st === 'error' ? t('retry') : t('download')) + '</button>';
    }
    html += '</div>';
    html += '<p class="note">' + t('engineHint') + '<br>' + t('srcHint') + '</p>';
    html += '</div>';

    html += convCard(false);
    body.innerHTML = html;
    wire();

    /* 下载中每 700ms 自己刷一次 */
    if (busy) {
      clearTimeout(S.poll);
      S.poll = setTimeout(function () { S.info = readInfo(); paint(); }, 700);
    } else if (st === 'done' && !S.doneLogged) {
      S.doneLogged = true;
      toast(t('okDl'));
    }
  }

  function convCard(disabled) {
    var info = S.info || {};
    var ready = !disabled && (S.plat === 'desktop' ? !!info.supported : (info.ready || info.installed));
    var h = '<div class="card"><h3>' + t('secConv') + '</h3>';
    h += '<div class="fld"><label>' + t('pick') + '</label><button class="btn" data-a="pick"' + (disabled ? ' disabled' : '') + '>' +
      esc(S.file ? S.file.name : t('noFile')) + '</button></div>';
    h += '<div class="fld"><label>' + t('target') + '</label><select id="ctarget">';
    for (var i = 0; i < TARGETS.length; i++) {
      h += '<option value="' + TARGETS[i][0] + '">' + TARGETS[i][1] + '</option>';
    }
    h += '</select></div>';
    h += '<div class="row">';
    h += '<button class="btn pri" data-a="start"' + (ready && S.file && !S.busy ? '' : ' disabled') + '>' + t('start') + '</button>';
    if (S.busy) h += '<button class="btn" data-a="stop">' + t('stop') + '</button>';
    if (S.outRel && S.conv === 'success') h += '<button class="btn ok" data-a="save">' + t('save') + '</button>';
    h += '</div>';
    h += '<p class="note">' + t('fileHint') + '</p>';
    h += '<div class="log" id="clog">' + esc(S.log || '') + '</div>';
    h += '</div>';
    return h;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function wire() {
    var nodes = body.querySelectorAll('[data-a]');
    for (var i = 0; i < nodes.length; i++) {
      (function (el) {
        el.onclick = function () { act(el.getAttribute('data-a')); };
      })(nodes[i]);
    }
    var logEl = body.querySelector('#clog');
    if (logEl) logEl.scrollTop = logEl.scrollHeight;
  }

  /* ---------------- 动作 ---------------- */
  function act(a) {
    if (a === 'download' || a === 'retry') return download();
    if (a === 'cancel') return cancelDl();
    if (a === 'remove') return removeEngine();
    if (a === 'unpack') return unpackOnly();
    if (a === 'pick') return pickFile();
    if (a === 'start') return startConv();
    if (a === 'stop') return stopConv();
    if (a === 'save') return saveOut();
  }

  function download() {
    var b = bridge();
    if (!b) return;
    var need = needed();
    var names = need.files.join(',');
    var urls = [], shas = [], sizes = [];
    for (var i = 0; i < need.files.length; i++) {
      var f = SRC[need.files[i]];
      urls.push(f.urls.join(';'));
      shas.push(f.sha);
      sizes.push(String(f.size));
    }
    S.speed = 0; S.lastDone = 0; S.lastTs = 0; S.doneLogged = false;
    var r;
    try {
      r = JSON.parse(b.chunkerEngineDownload(names, urls.join('|'), shas.join(','), sizes.join(',')));
    } catch (e) {
      return fail('E17', String(e));
    }
    if (!r.ok) return fail('E17', r.error || '');
    S.info = readInfo();
    paint();
  }

  function fail(code, detail) {
    var opt = { detail: detail || '?' };
    if (code === 'E19') opt.size = '约 100 MB';
    if (window.MCTErr && window.MCTErr.show) window.MCTErr.show(code, opt);
    else toast(detail || 'failed', true);
  }

  function cancelDl() {
    var b = bridge();
    if (!b) return;
    try { b.chunkerEngineCancel(); } catch (e) { }
    clearTimeout(S.poll);
    setTimeout(function () { S.info = readInfo(); paint(); }, 300);
  }

  function removeEngine() {
    var b = bridge();
    if (!b) return;
    var r;
    try { r = JSON.parse(b.chunkerEngineRemove()); } catch (e) { return toast(String(e), true); }
    if (!r.ok) return toast(r.error || 'failed', true);
    S.conv = ''; S.task = '';
    S.info = readInfo();
    paint();
    toast('已删除，空间释放了');
  }

  function unpackOnly() {
    // 引擎包已经在手机上，只是没解压：点一次下载按钮会走「校验 → 解压」的同一套流程
    download();
  }

  function pickFile() {
    var inp = root.getElementById('cpick');
    if (!inp) {
      inp = document.createElement('input');
      inp.type = 'file';
      inp.id = 'cpick';
      inp.accept = '.mcworld,.mctemplate,.zip,.mcpack';
      inp.style.display = 'none';
      inp.onchange = function () {
        var f = inp.files && inp.files[0];
        if (!f) return;
        if (f.size > 60 * 1048576) {
          toast(t('errBig').replace('%s', fmt(f.size)), true);
          return;
        }
        S.file = f;
        S.task = ''; S.conv = '';
        S.log = f.name + ' · ' + fmt(f.size);
        paint();
      };
      root.appendChild(inp);
    }
    inp.value = '';
    inp.click();
  }

  function startConv() {
    var targetEl0 = body.querySelector('#ctarget');
    var target0 = targetEl0 ? targetEl0.value : 'JAVA_1_21_11';
    var out0 = /^JAVA/.test(target0) ? '转换-Java版.zip' : '转换-基岩版.mcworld';
    if (S.plat === 'desktop') return startConvDesktop(S.file, target0, out0);
    var b = bridge();
    if (!b || !b.chunkerStart) return toast(t('errNoBridge'), true);
    if (!S.file) return;
    var targetEl = body.querySelector('#ctarget');
    var target = targetEl ? targetEl.value : 'JAVA_1_21_11';
    var outName = /^JAVA/.test(target) ? '转换-Java版.zip' : '转换-基岩版.mcworld';
    S.busy = true;
    S.conv = 'running';
    S.log = (S.log ? S.log + '\n' : '') + t('ready');
    paint();

    var f = S.file;
    f.arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf);
      var rel = 'chunker/in/' + Date.now() + '-' + String(f.name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
      var wr = b.writeAppFile(rel, b64(bytes));
      if (wr !== 'OK') throw new Error(t('errWrite').replace('%s', wr));
      var st;
      try { st = JSON.parse(b.chunkerStart(rel, target, outName)); } catch (e) { throw new Error(String(e)); }
      if (!st.ok) {
        if (st.code === 'ENGINE_MISSING') throw new Error(t('errMissing'));
        throw new Error(t('errStart').replace('%s', st.error || '?'));
      }
      S.task = st.id;
      watch(0);
    }).catch(function (e) {
      S.busy = false; S.conv = 'error';
      S.log += '\n失败：' + (e && e.message || e);
      paint();
    });
  }

  function startConvDesktop(file, target, outName) {
    if (!file) return;
    S.busy = true; S.conv = 'running'; S.outRel = '';
    S.log = (S.log ? S.log + '\n' : '') + t('ready');
    paint();
    var payload = { target: target, outName: outName };
    if (file.path) payload.inputPath = file.path;
    file.arrayBuffer().then(function (buf) {
      if (!payload.inputPath) payload.inputBase64 = b64(new Uint8Array(buf));
      return window.McDesktop.chunkerConvert(payload);
    }).then(function (r) {
      S.busy = false;
      if (r && r.log) S.log = String(r.log).slice(-8000);
      if (!r || !r.ok) {
        S.conv = 'error';
        S.log += '\n失败：' + ((r && r.error) || '?');
      } else {
        S.conv = 'success';
        S.log += '\n' + t('done') + '\n' + t('saved').replace('%s', (r.path || ''));
      }
      paint();
    }).catch(function (e) {
      S.busy = false; S.conv = 'error';
      S.log += '\n失败：' + (e && e.message || e);
      paint();
    });
  }

  function watch(n) {
    var b = bridge();
    if (!b || !S.task) return;
    if (n > 4000) {
      S.busy = false; S.conv = 'error'; S.log += '\n失败：转换超时'; paint(); return;
    }
    setTimeout(function () {
      var s;
      try { s = JSON.parse(b.chunkerStatus(S.task)); } catch (e) { return watch(n + 1); }
      if (s.log) S.log = s.log;
      if (s.state === 'success') {
        S.busy = false; S.conv = 'success';
        S.outRel = s.output || '';
        S.log += '\n' + t('done');
        paint();
        return;
      }
      if (s.state === 'error' || s.state === 'cancelled') {
        S.busy = false; S.conv = 'error';
        S.log += '\n失败：' + (s.error || s.state);
        paint();
        return;
      }
      paintLogOnly();
      watch(n + 1);
    }, 700);
  }

  function paintLogOnly() {
    var el = body.querySelector('#clog');
    if (el) { el.textContent = S.log || ''; el.scrollTop = el.scrollHeight; }
  }

  function stopConv() {
    var b = bridge();
    if (!b || !S.task) return;
    try { b.chunkerCancel(S.task); } catch (e) { }
    S.busy = false; S.conv = 'cancelled';
    S.log += '\n已取消';
    paint();
  }

  function saveOut() {
    var b = bridge();
    if (!b) return;
    var out = S.outRel;
    if (!out) { toast('没有可保存的结果', true); return; }
    var r = '';
    try {
      r = b.chunkerExport ? b.chunkerExport(out, '') : b.exportAppFile(out);
    } catch (e) { r = String(e); }
    if (/^ERR/.test(r)) { fail('E08', r.replace(/^ERR:/, '')); return; }
    toast(t('saved').replace('%s', r));
  }

  function b64(bytes) {
    var CH = 0x8000, out = [];
    for (var i = 0; i < bytes.length; i += CH) {
      out.push(String.fromCharCode.apply(null, bytes.subarray(i, i + CH)));
    }
    return btoa(out.join(''));
  }

  /* ---------------- 开关 ---------------- */
  function open() {
    S.plat = platform();
    S.info = readInfo();
    if (S.plat === 'desktop') {
      try {
        window.McDesktop.chunkerInfo().then(function (r) {
          S.info = r || { supported: false };
          paint();
        }).catch(function () { S.info = { supported: false }; paint(); });
      } catch (e) { S.info = { supported: false }; }
    }
    mask.classList.add('on');
    paint();
    // 引擎状态每次打开都自动重读一次；下载中途被打断的情况也靠这个恢复（桌面端的引擎信息走 IPC，不在这里刷）
    if (S.plat === 'android') setTimeout(function () { S.info = readInfo(); paint(); }, 400);
    return null;
  }
  function close() {
    clearTimeout(S.poll);
    mask.classList.remove('on');
  }
  $r('cx').onclick = close;
  mask.addEventListener('click', function (e) { if (e.target === mask) close(); });

  document.body.appendChild(host);

  window.MCTChunker = {
    version: '1.0.0',
    open: open,
    close: close,
    info: function () { return S.info || readInfo(); },
    download: download,
    remove: removeEngine,
    sources: function () { return JSON.parse(JSON.stringify(SRC)); },
    probe: function () { return mask.classList.contains('on'); }
  };

  /* 下载结束时（成功/失败）把对应提示弹出来：用户可能已经切到别的页面，靠定时回读兜底 */
  setInterval(function () {
    if (!mask.classList.contains('on')) return;
    var fresh = readInfo();
    if (fresh) S.info = fresh;
    var st = S.info && S.info.dl;
    if (st === 'error' && S.info.error && S.info.error !== S.lastErr) {
      S.lastErr = S.info.error;
      S.busy = false;
      var msg = String(S.info.error);
      if (/ENOSPC|No space|空间/i.test(msg)) fail('E19');
      else if (/SHA|校验|验証|verif/i.test(msg)) fail('E18', msg);
      else fail('E17', msg);
      paint();
    }
  }, 1200);

  /* 控制台注册：/jump saveconv（旧 id converter 也指到这里） */
  var registered = false;
  function reg() {
    if (registered || !window.MCTConsole || !window.MCTConsole.register) return;
    registered = true;
    try {
      window.MCTConsole.register('saveconv', {
        name: ['存档互转', '存檔互轉', 'World converter'],
        group: 'tools',
        open: function () { return open(); },
        probe: function () { return mask.classList.contains('on'); }
      });
    } catch (e) { }
  }
  reg();
  setTimeout(reg, 500);
  setTimeout(reg, 1500);
})();
