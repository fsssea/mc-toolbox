/* ===================================================================
 * console-cmd.js —— 指令控制台（1.3.0-beta10）
 * console-cmd.js -- command console (1.3.0-beta10)
 * -------------------------------------------------------------------
 * 干什么：给整个软件加一个指令台，第一条（暂时也是唯一一条）指令是
 *   /jump <界面ID>      直接跳到那个界面，不用一层层点按钮。
 * What it does: adds a command line for the whole app. The first (and for now
 * only) command is `/jump <viewId>`, which opens a screen without clicking
 * through the menus.
 *
 * 三条设计约束（都是被现有代码逼出来的）：
 * Three constraints, all forced by the existing code:
 *   1. 主程序 assets_app.js 是预编译的单行压缩文件，改不动，所以这里全部靠
 *      「点已有的按钮 / 调已有的全局函数」来跳转，不复制任何界面。
 *      1. The main bundle assets_app.js is pre-compiled and minified and cannot
 *         be edited, so every jump clicks an existing button or calls an
 *         existing global. No screen is duplicated here.
 *   2. 面板放在 shadow DOM 里，id 不会和主程序的撞车，样式也带不出去。
 *      2. The panel lives in a shadow root so its ids never collide with the
 *         main app and its CSS cannot leak out.
 *   3. 界面 ID 只认小写英文（[a-z][a-z0-9_]*），别的写法直接拒绝，免得以后
 *      中英文混着写分不清。
 *      3. View ids are lowercase English only ([a-z][a-z0-9_]*); anything else
 *         is refused so the namespace never mixes scripts.
 *
 * 对外接口（别的模块 / 扩展也能加自己的界面）：
 * Public API (other modules and extensions can register their own screens):
 *   window.MCTConsole.register(id, { name, group, open, probe })
 *   window.MCTConsole.run('/jump seedmap')
 *   window.MCTConsole.open() / close() / list()
 * =================================================================== */
(function () {
  'use strict';
  if (window.MCTConsole && window.MCTConsole.__inited) return;

  var VERSION = '1.0.0';
  var HIST_KEY = 'mct.console.hist.v1';
  var MAX_OUT = 240;

  /* ---------------- 文案（10 种语言，其余回落英文） ---------------- */
  /* ---------------- copy (10 languages, everything else falls back to English) ---------------- */
  var TXT = {
    zh_CN: ['控制台', '关闭', '运行', '输入 /jump <界面ID>；只输 /jump 就列出全部 ID', '暂时只有 /jump 一个指令。用法：/jump <界面ID>', '没有这个指令：', '没写界面 ID。用法：/jump <界面ID>', '没有这个界面：', '你是不是想：', '打开：', '这个界面已经打开了：', '这个界面要先打开存档：回主页点「选择文件」或「应用存储」', '打不开：', '全部界面 ID', '你已经在控制台里', '这个模块还没加载出来', '已跳转：', '基础', '存档相关', '工具', '创作与开发', '可以选下面这些：','界面 ID 只能是英文小写字母，例如 seedmap'],
    zh_TW: ['控制台', '關閉', '執行', '輸入 /jump <介面ID>；只輸入 /jump 就列出全部 ID', '目前只有 /jump 一個指令。用法：/jump <介面ID>', '沒有這個指令：', '沒寫介面 ID。用法：/jump <介面ID>', '沒有這個介面：', '你是不是想：', '開啟：', '這個介面已經開啟了：', '這個介面要先開啟存檔：回主頁點「選擇檔案」或「應用儲存」', '打不開：', '全部介面 ID', '你已經在控制台裡', '這個模組還沒載入', '已跳轉：', '基礎', '存檔相關', '工具', '創作與開發', '可以選下面這些：','介面 ID 只能是英文小寫字母，例如 seedmap'],
    en_US: ['Console', 'Close', 'Run', 'Type /jump <viewId>; bare /jump lists every id', 'Only /jump exists for now. Usage: /jump <viewId>', 'No such command: ', 'Missing view id. Usage: /jump <viewId>', 'No such view: ', 'Did you mean: ', 'Opening: ', 'That view is already open: ', 'This view needs an open archive: go back and pick a file', 'Could not open: ', 'All view ids', 'You are already in the console', 'That module is not loaded yet', 'Jumped to: ', 'Basics', 'Archive', 'Tools', 'Create & dev', 'Pick one of these:','A view id is lowercase English only, e.g. seedmap'],
    ja_JP: ['コンソール', '閉じる', '実行', '/jump <画面ID> を入力。ID を省略すると一覧を表示', '今は /jump だけです。使い方：/jump <画面ID>', 'そのコマンドはありません：', '画面 ID がありません。使い方：/jump <画面ID>', 'その画面はありません：', 'もしかして：', '開きます：', 'その画面はすでに開いています：', 'この画面はアーカイブを開く必要があります：ホームでファイルを選択してください', '開けません：', 'すべての画面 ID', 'すでにコンソール内です', 'そのモジュールはまだ読み込まれていません', '移動しました：', '基本', 'アーカイブ', 'ツール', '制作と開発', '次から選べます：','画面 ID は英小文字のみです（例：seedmap）'],
    ko_KR: ['콘솔', '닫기', '실행', '/jump <화면ID> 입력. ID 없이 /jump 만 입력하면 전체 목록', '지금은 /jump 하나뿐입니다. 사용법: /jump <화면ID>', '없는 명령입니다: ', '화면 ID가 없습니다. 사용법: /jump <화면ID>', '없는 화면입니다: ', '혹시 이걸 찾으셨나요: ', '여는 중: ', '이미 열려 있는 화면입니다: ', '이 화면은 보관 파일을 먼저 열어야 합니다: 홈에서 파일을 고르세요', '열 수 없습니다: ', '전체 화면 ID', '이미 콘솔 안입니다', '그 모듈이 아직 로드되지 않았습니다', '이동했습니다: ', '기본', '보관 파일', '도구', '제작 및 개발', '다음 중에서 고르세요: ','화면 ID는 영문 소문자만 가능합니다. 예: seedmap'],
    de_DE: ['Konsole', 'Schließen', 'Ausführen', '/jump <Ansichts-ID> eingeben; nur /jump listet alle IDs', 'Vorerst gibt es nur /jump. Verwendung: /jump <Ansichts-ID>', 'Kein solcher Befehl: ', 'Ansichts-ID fehlt. Verwendung: /jump <Ansichts-ID>', 'Keine solche Ansicht: ', 'Meinten Sie: ', 'Öffne: ', 'Diese Ansicht ist bereits offen: ', 'Diese Ansicht braucht ein geöffnetes Archiv: zuerst eine Datei wählen', 'Konnte nicht öffnen: ', 'Alle Ansichts-IDs', 'Sie sind bereits in der Konsole', 'Dieses Modul ist noch nicht geladen', 'Gewechselt zu: ', 'Basis', 'Archiv', 'Werkzeuge', 'Erstellen & Entwickeln', 'Wählen Sie eine davon: ','Eine Ansichts-ID besteht nur aus englischen Kleinbuchstaben, z. B. seedmap'],
    fr_FR: ['Console', 'Fermer', 'Exécuter', 'Tapez /jump <idVue> ; /jump seul liste tous les ids', 'Seule /jump existe pour l\'instant. Usage : /jump <idVue>', 'Commande inconnue : ', 'Id de vue manquant. Usage : /jump <idVue>', 'Vue inconnue : ', 'Vouliez-vous dire : ', 'Ouverture : ', 'Cette vue est déjà ouverte : ', 'Cette vue nécessite une archive ouverte : choisissez d\'abord un fichier', 'Impossible d\'ouvrir : ', 'Tous les ids de vue', 'Vous êtes déjà dans la console', 'Ce module n\'est pas encore chargé', 'Aller à : ', 'Base', 'Archive', 'Outils', 'Création et dev', 'Choisissez-en une : ','Un id de vue ne contient que des minuscules anglaises, par ex. seedmap'],
    es_ES: ['Consola', 'Cerrar', 'Ejecutar', 'Escribe /jump <idVista>; /jump solo lista todos los ids', 'Por ahora solo existe /jump. Uso: /jump <idVista>', 'No existe ese comando: ', 'Falta el id de vista. Uso: /jump <idVista>', 'No existe esa vista: ', '¿Querías decir: ', 'Abriendo: ', 'Esa vista ya está abierta: ', 'Esta vista necesita un archivo abierto: elige uno primero', 'No se pudo abrir: ', 'Todos los ids de vista', 'Ya estás en la consola', 'Ese módulo aún no se ha cargado', 'Fuiste a: ', 'Básico', 'Archivo', 'Herramientas', 'Crear y desarrollo', 'Elige uno de estos: ','El id de vista solo admite minúsculas inglesas, p. ej. seedmap'],
    pt_BR: ['Console', 'Fechar', 'Executar', 'Digite /jump <idTela>; /jump sozinho lista todos os ids', 'Por enquanto só existe /jump. Uso: /jump <idTela>', 'Comando inexistente: ', 'Faltou o id da tela. Uso: /jump <idTela>', 'Tela inexistente: ', 'Você quis dizer: ', 'Abrindo: ', 'Essa tela já está aberta: ', 'Esta tela precisa de um arquivo aberto: escolha um primeiro', 'Não foi possível abrir: ', 'Todos os ids de tela', 'Você já está no console', 'Esse módulo ainda não foi carregado', 'Foi para: ', 'Básico', 'Arquivo', 'Ferramentas', 'Criar e dev', 'Escolha um destes: ','O id da tela só aceita minúsculas em inglês, ex.: seedmap'],
    ru_RU: ['Консоль', 'Закрыть', 'Выполнить', 'Введите /jump <idЭкрана>; просто /jump выведет все id', 'Пока есть только /jump. Как пользоваться: /jump <idЭкрана>', 'Нет такой команды: ', 'Не указан id экрана. Как пользоваться: /jump <idЭкрана>', 'Нет такого экрана: ', 'Возможно, вы имели в виду: ', 'Открываю: ', 'Этот экран уже открыт: ', 'Этому экрану нужен открытый архив: сначала выберите файл', 'Не удалось открыть: ', 'Все id экранов', 'Вы уже в консоли', 'Этот модуль ещё не загружен', 'Переход: ', 'Основное', 'Архив', 'Инструменты', 'Создание и разработка', 'Выберите один из них: ','id экрана — только строчные английские буквы, например seedmap']
  };
  var TXT_KEYS = ['title', 'close', 'run', 'hint', 'onlyOne', 'unknownCmd', 'noId', 'notFound', 'didYouMean', 'going', 'already', 'needArchive', 'failOpen', 'allIds', 'self', 'notReady', 'jumped', 'gBase', 'gArchive', 'gTools', 'gDev', 'pickOne', 'idOnly'];

  function loc() {
    try { if (window.MCT_LANG && window.MCT_LANG.resolved) return window.MCT_LANG.resolved(); } catch (e) { }
    try { return localStorage.getItem('mcbeLang') || 'zh_CN'; } catch (e) { return 'zh_CN'; }
  }
  function t(key) {
    var i = TXT_KEYS.indexOf(key);
    var row = TXT[loc()] || TXT.en_US;
    var v = row && row[i];
    return v || TXT.en_US[i] || key;
  }

  /* ---------------- 视图名（中 / 繁 / 英，其余语言用英文名） ---------------- */
  /* ---------------- view names (zh / zh-TW / en; other languages use the English name) ---------------- */
  function name(n) {
    var l = loc();
    if (l === 'zh_CN') return n[0];
    if (l === 'zh_TW') return n[1];
    return n[2];
  }

  /* ---------------- 元素小工具 ---------------- */
  /* ---------------- element helpers ---------------- */
  function $(id) { return document.getElementById(id); }
  /* 真可见：自身不是 display:none，且祖先没把整块藏起来（offsetParent 为空就是藏在 display:none 的父级里） */
  /* Really visible: not display:none itself and no hidden ancestor (a null offsetParent means it sits inside a display:none parent) */
  function box(el) {
    if (!el) return false;
    var cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    return el.offsetParent !== null || cs.position === 'fixed';
  }
  function hasArchive() { try { return !!(window.MCStudio && window.MCStudio.archive); } catch (e) { return false; } }

  /* 点一个已有按钮。返回 null 表示点到了，返回字符串表示打不开的原因。 */
  /* Click an existing button: null means clicked, a string explains why not. */
  function clickId(id, label) {
    var b = $(id);
    if (!b) return t('notReady') + ' (' + id + ')';
    if (b.disabled) return label + ' · disabled';
    if (!box(b)) return hasArchive() ? (label + ' · ' + id) : t('needArchive');
    try { b.click(); return null; } catch (e) { return String(e && e.message || e); }
  }

  /* 不管看不看得见都点：制作器 / 创作工坊这两个按钮只在主页露出，处理逻辑一直都在 */
  /* Click even when hidden: the pack maker and creation studio buttons only show on the home screen, but their handlers are always there */
  function forceClick(id, label) {
    var b = $(id);
    if (!b) return t('notReady') + ' (' + id + ')';
    if (b.disabled) return label + ' · disabled';
    try { b.click(); return null; } catch (e) { return String(e && e.message || e); }
  }

  /* 打开「更多工具」里的一格（那些入口只在弹窗里，没有 id，只能按标题找）。 */
  /* Open one cell of the "more tools" sheet: those entries have no id, so we match the title. */
  function viaToolsItem(label) {
    var r = clickId('btnTools', label);
    if (r) return r;
    var body = $('modalBody');
    if (!body) return t('notReady') + ' (modalBody)';
    var items = Array.prototype.slice.call(body.querySelectorAll('.toolitem'));
    var hit = null;
    for (var i = 0; i < items.length; i++) {
      var b = items[i].querySelector('b');
      if (b && b.textContent.trim() === label) { hit = items[i]; break; }
    }
    if (!hit) { var m = $('modal'); if (m) m.style.display = 'none'; return label + ' · 找不到入口'; }
    try { hit.click(); return null; } catch (e) { return String(e && e.message || e); }
  }

  /* shadow DOM 里那种模块（API 文档 / 脚本体检）只能点它自己的浮球 */
  /* Modules that live in a shadow root (API docs / script checker) are opened by clicking their own floating button */
  function clickShadowFab(hostId) {
    var host = $(hostId);
    if (!host || !host.shadowRoot) return t('notReady') + ' (' + hostId + ')';
    var f = host.shadowRoot.getElementById('fab');
    if (!f) return t('notReady') + ' (' + hostId + ')';
    try { f.click(); return null; } catch (e) { return String(e && e.message || e); }
  }

  /* 关掉所有浮层（弹窗、独立分区、全屏面板），跳转前先清场 */
  /* Close every overlay (modal, independent panes, full-screen panels) so a jump starts clean */
  function closePanes() {
    var m = $('modal'); if (m) m.style.display = 'none';
    var ul = $('mctUl'); if (ul) { ul.classList.remove('on'); ul.style.display = 'none'; }
    try { if (window.mctCloseChunkEdit) window.mctCloseChunkEdit(); } catch (e) { }
    try { if (window.mctCloseKnowledge) window.mctCloseKnowledge(); } catch (e) { }
    ['mctSM', 'mctWT', 'mctDS', 'mctKBPane'].forEach(function (id) {
      var el = $(id); if (el) el.classList.add('hide');
    });
  }

  /* 关掉一切浮层，回主页 */
  /* Close every overlay and go back to the home screen */
  function goHome() {
    closePanes();
    /* 主程序把「独立分区」的返回按钮固定成这四个 id，点哪个都行，点第一个能看见的 */
    /* The app gives the independent panes four fixed back-button ids; click whichever is visible first */
    var backs = ['mapBack', 'nbtBack', 'dbBack', 'stBack'];
    for (var i = 0; i < backs.length; i++) {
      var b = $(backs[i]);
      if (b && box(b)) { try { b.click(); } catch (e) { } break; }
    }
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); }
    return null;
  }

  /* 闪一下目标（NBT 卡片这种「本来就在页面上」的界面用） */
  /* Flash the target for screens that already sit on the page (like the NBT card) */
  function flash(el) {
    if (!el) return;
    /* 主程序用 400ms 的定时器重建这一列，节点会被换掉，所以 1.4 秒内一直补 class */
    /* The app rebuilds this row on a 400ms timer, so the node gets replaced; keep re-adding the class for 1.4s */
    el.classList.add('mctJumpFlash');
    var iv = setInterval(function () {
      var cur = $('mctNbtBox');
      if (cur) cur.classList.add('mctJumpFlash');
    }, 150);
    setTimeout(function () {
      clearInterval(iv);
      var cur = $('mctNbtBox');
      if (cur) cur.classList.remove('mctJumpFlash');
    }, 1400);
  }

  /* ---------------- 界面注册表 ---------------- */
  /* ---------------- the view registry ---------------- */
  /* 每条：id（英文）、name（中/繁/英）、group、open()（返回 null 或错误说明）、probe()（可选，判断是否已在该界面） */
  /* Each row: id (English), name (zh / zh-TW / en), group, open() -> null or a reason, optional probe() */
  var VIEWS = [
    /* ---- 基础 ---- */
    { id: 'home', g: 'base', n: ['主页 / 文件列表', '主頁 / 檔案清單', 'Home / file list'], open: goHome },
    { id: 'market', g: 'base', n: ['市场', '市場', 'Market'], open: function () { if (window.MCT_MARKET) { window.MCT_MARKET.open(); return null; } return t('notReady') + ' (market)'; }, probe: function () { return !!$('mctMkt'); } },
    { id: 'ext', g: 'base', n: ['扩展中心', '擴充中心', 'Extensions'], open: function () { return clickId('btnExt', name(this.n)); } },
    { id: 'account', g: 'base', n: ['账号', '帳號', 'Account'], open: function () { return clickId('btnAcc', name(this.n)); } },
    { id: 'updatelog', g: 'base', n: ['更新日志', '更新日誌', 'Update log'], open: function () { if (window.mctShowUpdateLog) { window.mctShowUpdateLog(); return null; } return t('notReady') + ' (updatelog)'; }, probe: function () { var u = $('mctUl'); return !!(u && u.classList.contains('on')); } },
    { id: 'knowledge', g: 'base', n: ['知识讲解', '知識講解', 'Knowledge'], open: function () { if (window.mctOpenKnowledge) { window.mctOpenKnowledge(); return null; } return t('notReady') + ' (knowledge)'; }, probe: function () { var k = $('mctKBPane'); return !!(k && !k.classList.contains('hide')); } },
    { id: 'console', g: 'base', n: ['控制台', '控制台', 'Console'], open: function () { return 'SELF'; }, probe: function () { return true; } },
    { id: 'guide', g: 'base', n: ['使用指导', '使用指導', 'Guide'], open: function () { if (window.MCTGuide) { window.MCTGuide.open(); return null; } return t('notReady') + ' (guide)'; }, probe: function () { var g = $('mctGuideHost'); return !!(g && g.shadowRoot && g.shadowRoot.getElementById('gmask') && g.shadowRoot.getElementById('gmask').classList.contains('on')); } },

    /* ---- 存档相关 ---- */
    { id: 'hub', g: 'archive', n: ['工具中心', '工具中心', 'Tool hub'], open: function () { return clickId('btnToolHub', name(this.n)); } },
    { id: 'tools', g: 'archive', n: ['更多工具', '更多工具', 'More tools'], open: function () { return clickId('btnTools', name(this.n)); } },
    { id: 'toolbox', g: 'archive', n: ['离线工具集（20 个）', '離線工具集（20 個）', 'Offline tool set (20)'], open: function () { return viaToolsItem('工具中心'); } },
    { id: 'map', g: 'archive', n: ['世界观看', '世界觀看', 'World view'], open: function () { return clickId('btnMap', name(this.n)); } },
    { id: 'player', g: 'archive', n: ['玩家数据', '玩家資料', 'Player data'], open: function () { return clickId('btnPlayer', name(this.n)); } },
    { id: 'stats', g: 'archive', n: ['世界统计', '世界統計', 'World stats'], open: function () { return clickId('btnStats', name(this.n)); } },
    { id: 'localize', g: 'archive', n: ['附加包汉化', '附加包漢化', 'Add-on localization'], open: function () { return clickId('btnLocalize', name(this.n)); } },
    { id: 'namefix', g: 'archive', n: ['译名修正', '譯名修正', 'Name fixes'], open: function () { return clickId('btnNameFix', name(this.n)); } },
    { id: 'nbt', g: 'archive', n: ['完整 NBT 编辑', '完整 NBT 編輯', 'Full NBT editor'], open: function () { return jumpNbt(this); } },   /* 不设 probe：卡片本来就挂在页面上，每次 /jump nbt 都该滚过去闪一下 */
    { id: 'texture', g: 'archive', n: ['贴图生成器', '貼圖產生器', 'Texture studio'], open: function () { return viaToolsItem('贴图生成器'); } },
    { id: 'skin', g: 'archive', n: ['皮肤制作器', '外觀製作器', 'Skin studio'], open: function () { return viaToolsItem('皮肤制作器'); } },
    { id: 'cape', g: 'archive', n: ['披风制作器', '披風製作器', 'Cape studio'], open: function () { return viaToolsItem('披风制作器'); } },
    { id: 'java', g: 'archive', n: ['Java 存档', 'Java 存檔', 'Java world'], open: function () { return viaToolsItem('Java 存档'); } },
    { id: 'converter', g: 'archive', n: ['存档互转', '存檔互轉', 'World converter'], open: function () { return window.MCTChunker ? window.MCTChunker.open() : viaToolsItem('存档互转'); } },
    { id: 'modconv', g: 'archive', n: ['模组转换', '模組轉換', 'Mod converter'], open: function () { return viaToolsItem('模组转换'); } },

    /* ---- 工具 ---- */
    { id: 'seedmap', g: 'tools', n: ['种子查询器', '種子查詢器', 'Seed finder'], open: function () { if (window.mctOpenSeedMap) { window.mctOpenSeedMap(); return null; } return t('notReady') + ' (seedmap)'; }, probe: function () { var s = $('mctSM'); return !!(s && !s.classList.contains('hide')); } },
    { id: 'chunkedit', g: 'tools', n: ['区块 3D 查看器', '區塊 3D 檢視器', 'Chunk 3D viewer'], open: function () { if (!hasArchive()) return t('needArchive'); if (window.mctOpenChunkEdit) { window.mctOpenChunkEdit({}); return null; } return t('notReady') + ' (chunkedit)'; } },
    { id: 'worldtext', g: 'tools', n: ['文字索引', '文字索引', 'Text index'], open: function () { if (window.mctOpenWorldText) { window.mctOpenWorldText(); return null; } return t('notReady') + ' (worldtext)'; }, probe: function () { var w = $('mctWT'); return !!(w && !w.classList.contains('hide')); } },
    { id: 'vanilla', g: 'tools', n: ['原版物品表', '原版物品表', 'Vanilla item table'], open: function () { if (window.mctOpenVanillaTable) { window.mctOpenVanillaTable(); return null; } return t('notReady') + ' (vanilla)'; } },

    /* ---- 创作与开发 ---- */
    { id: 'maker', g: 'dev', n: ['制作器', '製作器', 'Pack maker'], open: function () { return forceClick('btnMaker', name(this.n)); } },
    { id: 'studio', g: 'dev', n: ['创作工坊', '創作工坊', 'Creation studio'], open: function () { return forceClick('btnCreator', name(this.n)); } },
    { id: 'scriptstudio', g: 'dev', n: ['脚本工坊', '腳本工坊', 'Script studio'], open: function () { if (window.MCToolboxStudio) { window.MCToolboxStudio.open(); return null; } return t('notReady') + ' (scriptstudio)'; } },
    { id: 'apidocs', g: 'dev', n: ['API 文档', 'API 文件', 'API docs'], open: function () { if (window.mcOpenApiDocs) { window.mcOpenApiDocs(); return null; } return clickShadowFab('mcApiDocsHost'); } },
    { id: 'inspector', g: 'dev', n: ['脚本体检', '腳本體檢', 'Script checker'], open: function () { return clickShadowFab('mcInspectorHost'); } },
    { id: 'devstudio', g: 'dev', n: ['开发者工具', '開發者工具', 'Dev tools'], open: function () { if (window.mctOpenDevStudio) { window.mctOpenDevStudio(); return null; } return t('notReady') + ' (devstudio)'; }, probe: function () { var d = $('mctDS'); return !!(d && !d.classList.contains('hide')); } }
  ];

  /* NBT 卡片不是独立界面，它长在 level.dat 那一行下面 —— 所以只能滚过去 + 闪一下 */
  /* The NBT card is not a separate screen; it lives under the level.dat row, so we scroll to it and flash it */
  function jumpNbt(view) {
    if (!hasArchive()) return t('needArchive');
    /* 卡片由主程序每 400ms 一拍重建；刚从别的分区回来时可能还没有，先回主页再等，最多 2.4 秒 */
    /* The card is rebuilt on the app's 400ms tick; right after another pane it may not exist yet, so return home first and wait up to 2.4s */
    var seq = runSeq, tries = 0;
    if (!(function () { var b = $('mctNbtBox'); return b && b.offsetParent; })()) goHome();
    (function wait() {
      var b = $('mctNbtBox');
      if (b && b.offsetParent) {
        /* 这张卡片有一万多像素高，居中滚会把视口停在卡片中段，所以直接对到卡片顶部下来 70px */
        /* This card is over ten thousand pixels tall; centring it parks the viewport mid-card, so align its top 70px below the edge instead */
        try {
          var y = b.getBoundingClientRect().top + (window.scrollY || window.pageYOffset || 0) - 70;
          window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
        } catch (e) { try { b.scrollIntoView(); } catch (e2) { } }
        flash(b);
        return;
      }
      if (++tries > 15) {
        /* 用户已经接着输别的指令时，别把这条迟到的报错插到新输出里 */
        /* If the user already typed the next command, do not drop this late error into the new output */
        if (seq === runSeq) out('err', t('failOpen') + 'nbt · ' + t('notReady') + ' (mctNbtBox)');
        return;
      }
      setTimeout(wait, 160);
    })();
    return null;
  }

  /* 别名：只放那些一眼就知道指哪儿的短写，别抢真 id */
  /* Aliases: only obvious short forms; never shadow a real id */
  var ALIAS = {
    seed: 'seedmap', seeds: 'seedmap', chunk: 'chunkedit', chunks: 'chunkedit', chunk3d: 'chunkedit',
    api: 'apidocs', apidoc: 'apidocs', script: 'scriptstudio', scripts: 'scriptstudio',
    check: 'inspector', pack: 'maker', world: 'map', level: 'nbt', leveldat: 'nbt', nbtedit: 'nbt',
    log: 'updatelog', files: 'home', main: 'home', start: 'home', table: 'vanilla'
  };

  function all() { return VIEWS.slice(); }
  function byId(id) {
    for (var i = 0; i < VIEWS.length; i++) if (VIEWS[i].id === id) return VIEWS[i];
    return null;
  }

  /* 模糊一点：前缀唯一就算命中，否则给建议 */
  /* Loose match: a unique prefix counts, otherwise offer suggestions */
  function resolve(arg) {
    var exact = byId(arg);
    if (exact) return { view: exact };
    if (ALIAS[arg]) { var a = byId(ALIAS[arg]); if (a) return { view: a, alias: true }; }
    var pre = VIEWS.filter(function (v) { return v.id.indexOf(arg) === 0; });
    if (pre.length === 1) return { view: pre[0], alias: true };
    if (pre.length > 1) return { near: pre.slice(0, 5).map(function (v) { return v.id; }) };
    var near = VIEWS.filter(function (v) {
      return v.id.indexOf(arg) >= 0 || arg.indexOf(v.id) >= 0 || v.id.slice(0, 2) === arg.slice(0, 2);
    }).slice(0, 5).map(function (v) { return v.id; });
    return { near: near };
  }

  /* ---------------- 面板 ---------------- */
  /* ---------------- the panel ---------------- */
  var host = document.createElement('div');
  host.id = 'mctConsoleHost';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  var CSS = '' +
    '*{box-sizing:border-box}' +
    '.cfab{display:flex;align-items:center;gap:6px;padding:10px 14px;border-radius:999px;' +
    'border:1px solid var(--line,#2c3340);background:var(--panel,#151a22);color:var(--fg,#e8edf5);' +
    'font:13px/1 system-ui,-apple-system,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.28);cursor:pointer}' +
    '.cfab b{font:600 13px/1 ui-monospace,Menlo,Consolas,monospace;color:var(--dir,#6ea8ff);letter-spacing:.5px}' +
    '.cmask{position:fixed;inset:0;z-index:2147483050;background:rgba(4,7,12,.5);display:none}' +
    '.cmask.on{display:flex;align-items:flex-end;justify-content:center}' +
    '.cpanel{width:100%;max-width:780px;height:min(72dvh,560px);display:flex;flex-direction:column;' +
    'background:var(--panel,#121821);border:1px solid var(--line2,#2c3340);border-radius:14px 14px 0 0;' +
    'box-shadow:0 -12px 44px rgba(0,0,0,.5);overflow:hidden;' +
    'font:13px/1.55 system-ui,-apple-system,sans-serif;color:var(--fg,#e8edf5)}' +
    '.chead{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:11px 12px;' +
    'border-bottom:1px solid var(--line2,#2c3340);background:var(--panel3,#161d27)}' +
    '.chead b{font-size:13px}' +
    '.chead .tag{font:11px/1 ui-monospace,Menlo,Consolas,monospace;padding:3px 7px;border-radius:6px;' +
    'background:rgba(31,194,172,.16);color:var(--dir,#9dc0ff);border:1px solid rgba(31,194,172,.32)}' +
    '.chead .sp{flex:1 1 auto}' +
    '.chead button{border:1px solid var(--line2,#2c3340);background:transparent;color:var(--fg2,#c7d0dd);' +
    'border-radius:8px;padding:6px 11px;font:12px/1 system-ui,sans-serif;cursor:pointer}' +
    '.cout{flex:1 1 auto;overflow:auto;padding:10px 12px 6px;font:12.5px/1.62 ui-monospace,Menlo,Consolas,monospace;' +
    '-webkit-overflow-scrolling:touch}' +
    '.cout .ln{white-space:pre-wrap;word-break:break-word;margin:0 0 2px}' +
    '.cout .ln.cmd{color:var(--dir,#8fc0ff)}.cout .ln.ok{color:#6fdcac}.cout .ln.err{color:#ff9090}' +
    '.cout .ln.info{color:var(--sub,#93a0b4)}.cout .ln.sys{color:var(--muted,#6f7b8c)}' +
    '.cout .ln.id{color:var(--fg2,#c7d0dd)}' +
    '.cout .ln.id i{font-style:normal;color:var(--muted,#6f7b8c)}' +
    '.cchips{flex:0 0 auto;display:flex;gap:6px;overflow-x:auto;padding:0 12px 8px;' +
    '-webkit-overflow-scrolling:touch;scrollbar-width:none}' +
    '.cchips::-webkit-scrollbar{display:none}' +
    '.cchips:empty{display:none}' +
    '.cchips .chip{flex:0 0 auto;border:1px solid var(--line2,#2c3340);background:var(--panel3,#161d27);' +
    'color:var(--fg2,#c7d0dd);border-radius:8px;padding:6px 10px;font:11.5px/1 ui-monospace,Menlo,Consolas,monospace;cursor:pointer}' +
    '.cchips .chip:active{transform:scale(.97)}' +
    '.cbar{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:9px 10px calc(9px + env(safe-area-inset-bottom,0px));' +
    'border-top:1px solid var(--line2,#2c3340);background:var(--panel3,#161d27)}' +
    '.cbar .pb{flex:1 1 auto;display:flex;align-items:center;gap:7px;padding:8px 10px;border-radius:10px;' +
    'border:1px solid var(--line2,#2c3340);background:var(--panel,#121821)}' +
    '.cbar .p{color:var(--dir,#6ea8ff);font:600 14px/1 ui-monospace,Menlo,Consolas,monospace}' +
    '.cbar input{flex:1 1 auto;min-width:0;border:0;outline:0;background:transparent;color:inherit;' +
    'font:13px/1.4 ui-monospace,Menlo,Consolas,monospace}' +
    '.cbar .go{flex:0 0 auto;border:1px solid var(--primary,#2f7df6);background:var(--primary,#2f7df6);color:#fff;border-radius:9px;' +
    'padding:9px 15px;font:600 12.5px/1 system-ui,sans-serif;cursor:pointer}' +
    '.cmask.eat{background:rgba(4,7,12,.5)}' +
    '.mctJumpFlash{animation:mctJf 1.3s ease}' +
    '@keyframes mctJf{0%,100%{box-shadow:none}18%,62%{box-shadow:0 0 0 2px var(--primary,#2f7df6),0 0 18px rgba(31,194,172,.5)}}' +
    '@media(max-width:600px){.cpanel{height:min(78dvh,620px)}.cfab{padding:9px 12px;font-size:12px}}' +
    '@media(prefers-reduced-motion:reduce){.mctJumpFlash{animation:none}}';

  /* 主文档里也放一份 keyframes：被闪的是主程序生成的 #mctNbtBox，不在 shadow DOM 里 */
  /* Keep a copy of the keyframes in the main document: the flashed node is #mctNbtBox from the bundle, outside the shadow root */
  (function docFlash() {
    if (document.getElementById('mctJumpFlashCss')) return;
    var st = document.createElement('style');
    st.id = 'mctJumpFlashCss';
    st.textContent = '.mctJumpFlash{animation:mctJf 1.3s ease}' +
      '@keyframes mctJf{0%,100%{box-shadow:none}18%,62%{box-shadow:0 0 0 2px var(--primary,#2f7df6),0 0 18px rgba(31,194,172,.5)}}' +
      /* 控制台开着时让开左下角 DEV 浮球（它压在输入框上）；这条必须写在主文档里才选得中 */
      /* While the console is open, step aside for the DEV bubble at the bottom-left (it sits on the input); this rule must live in the main document to match it */
      'body.mct-con #mcdFab,body.mct-con #devBtn{visibility:hidden !important}';
    (document.head || document.documentElement).appendChild(st);
  })();

  root.innerHTML = '<style>' + CSS + '</style>' +
    '<button class="cfab" id="cfab" type="button" title="/jump &lt;viewId&gt;"><b>&gt;_</b><span></span></button>' +
    '<div class="cmask" id="cmask">' +
    '<div class="cpanel" role="dialog" aria-modal="true">' +
    '<div class="chead"><b id="ctitle"></b><span class="tag">/jump</span><span class="sp"></span>' +
    '<button id="cx" type="button"></button></div>' +
    '<div class="cout" id="cout"></div>' +
    '<div class="cchips" id="cchips"></div>' +
    '<div class="cbar"><div class="pb"><span class="p">/</span>' +
    '<input id="cin" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" ' +
    'aria-label="command" placeholder="jump &lt;viewId&gt;"></div>' +
    '<button class="go" id="cgo" type="button"></button></div>' +
    '</div></div>';

  var $r = function (id) { return root.getElementById(id); };
  var fab = $r('cfab'), mask = $r('cmask'), outEl = $r('cout'), inp = $r('cin'), chips = $r('cchips');
  var openFlag = false, hist = [], hIdx = -1, booted = false, firstOpen = true, runSeq = 0;

  /* 语言一变就重刷面板上的固定文案 */
  /* Refresh the fixed copy whenever the UI language changes */
  function paint() {
    $r('ctitle').textContent = t('title');
    $r('cx').textContent = t('close');
    $r('cgo').textContent = t('run');
    fab.querySelector('span').textContent = t('title');
    inp.placeholder = 'jump <viewId>';
  }

  function scrollEnd() { outEl.scrollTop = outEl.scrollHeight; }

  function out(kind, text) {
    var d = document.createElement('div');
    d.className = 'ln ' + kind;
    d.textContent = text;
    outEl.appendChild(d);
    while (outEl.childNodes.length > MAX_OUT) outEl.removeChild(outEl.firstChild);
    scrollEnd();
    return d;
  }

  /* ID 列表：按组打出来，一行放不下就自动折行 */
  /* The id list, printed by group and wrapped naturally */
  function listAll() {
    out('info', t('allIds') + ' · ' + VIEWS.length);
    var groups = [['base', t('gBase')], ['archive', t('gArchive')], ['tools', t('gTools')], ['dev', t('gDev')]];
    groups.forEach(function (g) {
      var rows = VIEWS.filter(function (v) { return v.g === g[0]; });
      if (!rows.length) return;
      out('sys', '— ' + g[1] + ' —');
      rows.forEach(function (v) {
        var d = document.createElement('div');
        d.className = 'ln id';
        var b = document.createElement('span');
        b.textContent = v.id;
        var i = document.createElement('i');
        i.textContent = '  ' + name(v.n);
        d.appendChild(b); d.appendChild(i);
        outEl.appendChild(d);
      });
    });
    while (outEl.childNodes.length > MAX_OUT) outEl.removeChild(outEl.firstChild);
    scrollEnd();
  }

  /* 输入时的候选 */
  /* Candidates while typing */
  function chipsFor(raw) {
    var s = raw.replace(/^\//, '').trim().toLowerCase();
    var body = s.indexOf('jump') === 0 ? s.slice(4).trim() : s;
    var list = VIEWS.filter(function (v) {
      if (!body) return true;
      return v.id.indexOf(body) === 0 || name(v.n).indexOf(body) >= 0;
    }).slice(0, 8);
    chips.innerHTML = '';
    if (!list.length) return;
    list.forEach(function (v) {
      var b = document.createElement('button');
      b.className = 'chip';
      b.type = 'button';
      b.textContent = v.id;
      b.title = name(v.n);
      b.addEventListener('click', function () {
        inp.value = 'jump ' + v.id;
        chips.innerHTML = '';
        run(inp.value);
      });
      chips.appendChild(b);
    });
  }

  function pushHist(line) {
    if (hist[hist.length - 1] !== line) hist.push(line);
    if (hist.length > 40) hist = hist.slice(-40);
    hIdx = hist.length;
    try { localStorage.setItem(HIST_KEY, JSON.stringify(hist.slice(-20))); } catch (e) { }
  }
  function loadHist() {
    try {
      var a = JSON.parse(localStorage.getItem(HIST_KEY) || '[]');
      if (Array.isArray(a)) hist = a.slice(-20);
    } catch (e) { }
    hIdx = hist.length;
  }

  /* 真正执行一条指令 */
  /* Actually run one command line */
  function run(raw) {
    var line = String(raw == null ? '' : raw).trim();
    if (!line) return;
    runSeq++;
    var full = line.charAt(0) === '/' ? line : '/' + line;   /* 允许省掉开头的 / (a leading slash is optional) */
    out('cmd', full);
    pushHist(full);
    var body = full.slice(1).trim();
    var parts = body.split(/\s+/);
    var cmd = (parts[0] || '').toLowerCase();

    if (!cmd) { listAll(); return; }
    if (cmd !== 'jump') { out('err', t('unknownCmd') + cmd + '（' + t('onlyOne') + '）'); return; }

    var arg = (parts[1] || '').toLowerCase();
    if (!arg) { out('info', t('pickOne')); listAll(); return; }
    if (!/^[a-z][a-z0-9_]*$/.test(arg)) { out('err', t('idOnly') + '（' + arg + '）'); return; }

    var r = resolve(arg);
    if (!r.view) {
      out('err', t('notFound') + arg);
      if (r.near && r.near.length) out('info', t('didYouMean') + r.near.join(' / '));
      return;
    }
    var v = r.view;

    if (v.probe && v.probe()) { out('ok', t('already') + v.id + ' · ' + name(v.n)); return; }

    /* 跳转＝切界面，先把上一个大开的面板收掉，免得两层叠在一起 */
    /* A jump switches screens, so close the previous full-screen panel first instead of stacking them */
    if (v.id !== 'home') closePanes();
    var err = null;
    try { err = v.open(); } catch (e) { err = String(e && e.message || e); }

    if (err === 'SELF') { out('info', t('self')); return; }
    if (err) {
      /* 需要先开存档这种「正常原因」就不再套一层「打不开」 */
      /* For an ordinary reason like "needs an archive", drop the extra "could not open" prefix */
      if (err === t('needArchive')) out('err', err);
      else out('err', t('failOpen') + v.id + ' · ' + err);
      return;
    }

    out('ok', t('jumped') + v.id + ' · ' + name(v.n));
    /* 目标界面是全屏的，控制台自己让开 (the target is full screen, so the console steps aside) */
    setTimeout(function () { if (v.id !== 'console') close(); }, 190);
  }

  function open() {
    paint();
    openFlag = true;
    try { document.body.classList.add('mct-con'); } catch (e) { }
    mask.classList.add('on');
    if (!booted) {
      booted = true;
      out('sys', t('title') + ' · v' + VERSION + ' · ' + VIEWS.length + ' ids');
      out('info', t('hint'));
      /* 第一次打开就把 32 个 ID 摊开，省得用户先猜一遍 */
      /* Dump all 32 ids on the first open so nobody has to guess first */
      listAll();
    }
    chipsFor('');
    setTimeout(function () {
      try { inp.focus(); } catch (e) { }
      /* 第一次打开停在顶部（先看说明和 ID 总表），之后打开停在最新一条 */
      /* The first open stays at the top (banner + full id table); later opens stay at the newest line */
      outEl.scrollTop = firstOpen ? 0 : outEl.scrollHeight;
      firstOpen = false;
    }, 60);
  }
  function close() {
    openFlag = false;
    try { document.body.classList.remove('mct-con'); } catch (e) { }
    mask.classList.remove('on');
    chips.innerHTML = '';
  }
  function toggle() { if (openFlag) close(); else open(); }

  /* ---------------- 事件 ---------------- */
  /* ---------------- wiring ---------------- */
  fab.addEventListener('click', open);
  $r('cx').addEventListener('click', close);
  mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
  $r('cgo').addEventListener('click', function () { run(inp.value); inp.value = ''; chipsFor(''); });
  inp.addEventListener('input', function () { chipsFor(inp.value); });
  inp.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      var v = inp.value;
      inp.value = '';
      chipsFor('');
      run(v);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!hist.length) return;
      hIdx = Math.max(0, hIdx - 1);
      inp.value = String(hist[hIdx] || '').replace(/^\//, '');
      chipsFor(inp.value);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!hist.length) return;
      hIdx = Math.min(hist.length, hIdx + 1);
      inp.value = hIdx >= hist.length ? '' : String(hist[hIdx] || '').replace(/^\//, '');
      chipsFor(inp.value);
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });

  /* 快捷键：Ctrl + ` 开关控制台（和主程序现有的快捷键不冲突） */
  /* Shortcut: Ctrl + ` toggles the console (no clash with the keys the app already uses) */
  /* 挂在 window 的捕获阶段：主程序自己在 document 上也有按键处理，挂在 window 才能保证先收到 */
  /* On window in the capture phase: the app also handles keys on document, and window capture always runs first */
  window.addEventListener('keydown', function (e) {
    if (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === '`' || e.key === '~' || e.code === 'Backquote')) {
      e.preventDefault();
      toggle();
      return;
    }
    /* 面板开着时，不论焦点在哪儿，Esc 先关控制台 */
    /* While the panel is open, Esc closes the console no matter where the focus is */
    if (openFlag && e.key === 'Escape') { close(); }
  }, true);

  /* 语言切换后重刷文案（旧输出保留，历史本来就是历史） */
  /* Repaint copy after a language switch (old output stays; history is history) */
  try { window.addEventListener('mctlangchange', function () { try { paint(); } catch (e) { } }); } catch (e) { }

  /* 挂到右下角的浮球栈里，跟 API 文档 / 脚本体检 / 脚本工坊 排一起 */
  /* Mount into the floating stack on the right, next to API docs / checker / script studio */
  (function mount() {
    var stack = document.getElementById('mctFabStack');
    if (!stack) { stack = document.createElement('div'); stack.id = 'mctFabStack'; document.body.appendChild(stack); }
    stack.appendChild(host);
  })();

  loadHist();
  paint();

  window.MCTConsole = {
    __inited: true,
    version: VERSION,
    open: open,
    close: close,
    toggle: toggle,
    run: run,
    list: function () {
      return VIEWS.map(function (v) { return { id: v.id, group: v.g, name: name(v.n) }; });
    },
    /* 别的模块 / 扩展想加自己的界面，就往这儿塞一条 */
    /* Other modules and extensions add their own screen here */
    register: function (id, opt) {
      id = String(id || '').toLowerCase();
      if (!/^[a-z][a-z0-9_]*$/.test(id)) return false;
      if (byId(id)) return false;
      opt = opt || {};
      VIEWS.push({
        id: id,
        g: opt.group === 'archive' || opt.group === 'tools' || opt.group === 'dev' ? opt.group : 'dev',
        n: opt.name || [id, id, id],
        open: typeof opt.open === 'function' ? opt.open : function () { return t('notReady') + ' (' + id + ')'; },
        probe: typeof opt.probe === 'function' ? opt.probe : null
      });
      return true;
    }
  };
})();
