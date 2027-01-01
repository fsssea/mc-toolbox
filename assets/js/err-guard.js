/* MC工具箱 · 故障提示与自检 (MC Toolbox · fault guard)
   一个地方集中放「出错时到底该怎么跟人说」：内部文件缺失、存储写不进、压缩包坏了、导出失败、
   离线缓存没装好、WebView 太旧、内存不够……每条都有：发生了什么 / 为什么会这样 / 现在怎么办 / 一个能点的按钮。

   原则：只解释和给办法，绝不替用户关掉软件（不 window.close、不自动退出）。
   (One place for every "something broke" message: what happened, why, what to do, and a button that does it.
   It never closes the app on the user's behalf.) */
(function () {
  'use strict';

  var HOST_ID = 'mctErrHost';
  var shown = {};          /* code -> 上次弹出的时间，短时间同一条不重复弹 */
  var history = [];        /* 最近几条错误，用于诊断 */
  var queue = [];          /* 同时来多条时排队 */
  var openNow = null;
  var inited = false;
  var lastMissing = [];

  var VERSION = '1.0.0';
  var DL_URL = 'https://mctoolbox.pages.dev/dl/';
  var DOC_URL = 'https://mctoolbox.pages.dev/';

  /* ---------------- 文案 ---------------- */
  /* 每条：t 标题 / w 发生了什么 / y 为什么会这样 / s 现在怎么办（数组）/ a 按钮（默认按码给） */
  var MSG = {
    zh_CN: {
      dialogTitle: '出了点问题', lblWhy: '为什么会这样', lblDo: '现在怎么办',
      again: '再来一条', later: '先不管', copyDiag: '复制诊断信息', saveDiag: '保存诊断文件',
      copied: '诊断信息已复制', retry: '重试', reload: '重新加载', redownload: '去重新下载',
      openFolder: '打开下载页', closeTip: '关掉这条提示不会退出软件，其它功能还能继续用。',
      count: '还有 {n} 条提示等着',
      E01: {
        t: '软件的内部文件不完整',
        w: '启动自检发现这几样文件没找到或打不开：{files}',
        y: '常见于下载 / 解压过程中断、手机上省空间清理把文件删了、解压软件漏了子目录，或者安装包本身没下完整。',
        s: ['重新下载一份完整的安装包 / 压缩包，解压后整个目录一起用，别只拷 index.html。',
          '如果是浏览器打开的网页版，按 Ctrl+F5（手机上清一次站点缓存）强制重下。',
          '确认文件还在的话，也可以点「先不管」继续用，缺的那块功能会报错。']
      },
      E02: {
        t: '界面一直没起来',
        w: '等了 {sec} 秒还没看到主界面。',
        y: '一般是某个大脚本加载慢或被拦住了：网络代理、广告拦截、系统省电清理、存储空间不足都可能拖住。',
        s: ['点「重新加载」再试一次。', '换 Wi-Fi / 关掉代理和广告拦截再开。',
          '还是不行就重新下载安装包：可能有大文件损坏了。']
      },
      E03: {
        t: '主程序没跑起来',
        w: '主程序脚本没有正常执行完（多半是 assets_app.js）：{detail}',
        y: '文件缺了、下坏了，或者被安全软件改了；也可能是系统 WebView 太旧解析不了。',
        s: ['先点「重新加载」。', '还这样就把安装包重新下一遍（别用断点续传下了一半的）。',
          '如果是很老的安卓机，去应用商店更新「Android System WebView」。']
      },
      E04: {
        t: '存不进去了（空间满了）',
        w: '刚才那次保存没成功：浏览器给本软件的存储配额用完了。',
        y: '附加包是按 base64 存在本地存储里的，两个大材质包就能把配额顶满；满了以后所有保存都会静默失败。',
        s: ['删掉几个不用的服务器档案或附加包，再保存一次。',
          '同一个包只留最高版本，旧版本删掉。',
          '重要档案先「导出 zip」存到手机文件里，再清理。']
      },
      E05: {
        t: '本地数据读坏了',
        w: '存档区里的数据不是合法 JSON，已经读到一半失败了。',
        y: '多半是上次写到一半断电 / 被杀进程，或者别的地方写进了坏内容。为了不覆盖你的数据，这次没有自动清空。',
        s: ['点「重试」再读一次（偶尔一次能读出来）。',
          '确实读不出来，可以点「清空重建」——注意这会丢掉这份存档，先把能导出的导出。',
          '以后重要档案定期导出 zip 备份。']
      },
      E06: {
        t: '这个包太大了，装不下',
        w: '「{name}」加进去会超过本地存储上限（当前上限约 {cap}）。',
        y: '包是以 base64 文本存的，体积会比原文件大三分之一左右；浏览器给单个站点一般只有 5MB 上下。',
        s: ['只留这个包的关键部分（比如去掉贴图，只留 manifest 和行为文件）。',
          '删掉别的包腾地方，再导入。',
          '确实需要大包，就改用「导出 zip」把服务器整包存到文件里，官方客户端那边手动装。']
      },
      E07: {
        t: '这个压缩包读不了',
        w: '导入时解包失败：{detail}',
        y: '要么不是 zip（.mcpack / .mcaddon 其实就是 zip），要么包里没有 manifest.json，要么文件下坏了只有一半。',
        s: ['确认后缀是 .mcpack / .mcaddon / .zip，不是改名出来的。',
          '用文件管理器打开看一眼，里面应该有 manifest.json。',
          '重新导出一份再试；实在不行用官方的包做对照。']
      },
      E08: {
        t: '导出 / 下载没成功',
        w: '生成的文件没能交给系统保存：{detail}',
        y: '浏览器拦了自动下载、系统没给写文件的权限，或者手机存储满了。',
        s: ['再点一次导出；浏览器弹「允许下载」就选允许。',
          '换个浏览器（Chrome / Edge）打开网页版再导出。',
          '手机上确认还有剩余空间。']
      },
      E09: {
        t: '这个版本已经停用了',
        w: '当前版本 {ver} 被官方标记为停止支持。',
        y: '通常是这个版本有严重问题（比如能绕过收费接口）；继续用可能出数据问题。',
        s: ['点「去重新下载」拿最新内测版。', '换新版后原来的档案可以照常打开。']
      },
      E10: {
        t: '离线缓存没装好',
        w: '后台缓存（Service Worker）注册失败：{detail}',
        y: '断网打开时会用不到缓存；某些浏览器隐私模式、或被系统清理过缓存也会这样。',
        s: ['联网状态下重新加载一次，让它重新装缓存。',
          '浏览器设置里确认没禁用「网站存储 / Cookie」。',
          '只是断网打不开的话，联网打开一次就好。']
      },
      E11: {
        t: '语言包缺了一块',
        w: '当前语言（{lang}）的词条没加载全：{detail}',
        y: 'lang/ 目录下这个语言的文件缺失或版本对不上，界面会有一部分回退成英文。',
        s: ['在设置里切一次别的语言再切回来。', '重新下载安装包补齐 lang/ 目录。',
          '不影响功能，只是有的词显示英文。']
      },
      E12: {
        t: '网络资源都连不上',
        w: '市场 / 公共名录的几个源都试过了，全部失败：{detail}',
        y: '没网、被墙、DNS 污染、公司网络拦截，或者几个源同时挂了。',
        s: ['确认手机真的联网了（打开浏览器试试）。', '换个网络（流量 / 别的 Wi-Fi）再点重试。',
          '本软件的主体功能全离线，连不上也能正常编辑包。']
      },
      E13: {
        t: '系统 WebView 太旧',
        w: '当前 WebView 版本跑不动现在的界面。',
        y: '安卓 8 那批机器如果从没更新过 WebView（Chrome 70 以前），新语法直接语法报错、白屏。',
        s: ['应用商店搜「Android System WebView」更新到最新。', '或者用 Chrome 打开同目录的 index.html。',
          '更新 WebView 不用重装本软件，重开就行。']
      },
      E14: {
        t: '内存不够用了',
        w: '处理过程中内存被打满：{detail}',
        y: '大存档、大 NBT、超大结构预览都会吃内存；手机后台开太多也会。',
        s: ['关掉别的应用，再重试。', '把大文件拆小一点处理（比如分区块看）。',
          '刷新页面能立刻把内存还回去。']
      },
      E15: {
        t: '权限被拒绝了',
        w: '系统没给这个操作需要的权限：{detail}',
        y: '读写文件、保存到相册、访问 Android/data 都需要授权；浏览器也可能拦。',
        s: ['在系统设置里给本软件开「存储 / 文件」权限。',
          '浏览器里点地址栏左边的锁，把文件权限放行。',
          '安卓 11 以后 Android/data 受限制，改用「共享 / 导出」再手动放。']
      },
      E16: {
        t: '碰到了一个没预料到的错误',
        w: '{detail}',
        y: '这条不在已知故障清单里，可能是新情况。',
        s: ['点「重试」看看是不是偶发。', '还复现就点「复制诊断信息」发给我，我照着修。',
          '不影响的话先「先不管」，继续用别的功能。']
      },
      E17: {
        t: '转换引擎没下载下来',
        w: '存档互转要用的引擎下载失败了：{detail}',
        y: '可能是网络断了、下载源访问不了，或者下到一半被系统清理掉。这个版本不再把引擎打进安装包，第一次用要联网拿一次。',
        s: ['换个网络（Wi-Fi / 流量互换）再点一次「下载引擎」。',
          '还不行就点「换源」，软件会自己试下一个下载地址。',
          '不着急用转换的话先「先不管」，别的功能都不受影响。']
      },
      E18: {
        t: '引擎文件校验没通过',
        w: '下下来的引擎和官方记录对不上：{detail}',
        y: '多半是下载被中间环节改坏、或者服务器给了半截文件（代理、加速器常见）。',
        s: ['点「重试」重新下一遍，软件会删掉坏文件。',
          '还不过就换源再试。',
          '实在不行手动从官方仓库下载三个文件放进手机里。']
      },
      E19: {
        t: '手机空间不够放引擎',
        w: '引擎解压后要占接近 100 MB，刚才写不进去了。',
        y: '转换引擎解压后接近 100 MB，加上存档临时文件，空间紧的时候会中途失败。',
        s: ['清一点空间（相册、别的应用缓存）再来。',
          '用完之后点「删除引擎」能把这 100 MB 立刻收回来。',
          '删掉不用的存档转换结果。']
      },
      diagHead: 'MC工具箱诊断信息',
      diagVer: '版本', diagUA: '系统', diagURL: '页面', diagLang: '语言', diagStore: '本地存储',
      diagSW: '离线缓存', diagMiss: '缺失文件', diagHist: '最近的错误'
    },
    zh_TW: {
      dialogTitle: '出了點問題', lblWhy: '為什麼會這樣', lblDo: '現在怎麼辦',
      again: '再來一條', later: '先不管', copyDiag: '複製診斷資訊', saveDiag: '儲存診斷檔',
      copied: '診斷資訊已複製', retry: '重試', reload: '重新載入', redownload: '去重新下載',
      openFolder: '開啟下載頁', closeTip: '關掉這條提示不會退出軟體，其它功能還能繼續用。',
      count: '還有 {n} 條提示等著',
      E01: {
        t: '軟體的內部檔案不完整',
        w: '啟動自檢發現這幾樣檔案沒找到或打不開：{files}',
        y: '常見於下載 / 解壓中斷、手機省空間清理把檔案刪了、解壓軟體漏了子目錄。',
        s: ['重新下載一份完整的安裝包 / 壓縮檔，解壓後整個目錄一起用。',
          '網頁版按 Ctrl+F5 強制重下。', '檔案還在的話也可以點「先不管」繼續用。']
      },
      E02: { t: '介面一直沒起來', w: '等了 {sec} 秒還沒看到主介面。', y: '某個大腳本載入慢或被攔住。', s: ['點「重新載入」再試一次。', '換網路、關代理再開。'] },
      E03: { t: '主程式沒跑起來', w: '主程式腳本沒有正常執行完（多半是 assets_app.js）：{detail}', y: '檔案缺了、下壞了，或 WebView 太舊。', s: ['先「重新載入」。', '還這樣就重新下載安裝包。'] },
      E04: { t: '存不進去了（空間滿了）', w: '剛才那次儲存沒成功：儲存配額用完了。', y: '附加包以 base64 存在本機，兩個大材質包就能頂滿。', s: ['刪掉幾個不用的檔案或包。', '重要檔案先匯出 zip。'] },
      E05: { t: '本機資料讀壞了', w: '存檔區的資料不是合法 JSON。', y: '多半是寫到一半斷電或被砍掉。這次沒有自動清空。', s: ['點「重試」再讀一次。', '讀不出來可清空重建，先把能匯出的匯出。'] },
      E06: { t: '這個包太大，裝不下', w: '「{name}」加進去會超過本機上限（約 {cap}）。', y: '包以 base64 文字儲存，體積會大三分之一左右。', s: ['只留關鍵部分。', '刪掉別的包騰空間。'] },
      E07: { t: '這個壓縮檔讀不了', w: '匯入時解包失敗：{detail}', y: '不是 zip、沒有 manifest.json，或檔案下壞了。', s: ['確認副檔名是 .mcpack / .mcaddon。', '重新匯出一份再試。'] },
      E08: { t: '匯出 / 下載沒成功', w: '檔案沒能交給系統儲存：{detail}', y: '瀏覽器攔了下載、沒權限，或空間滿了。', s: ['再點一次匯出，允許下載。', '換 Chrome / Edge 再試。'] },
      E09: { t: '這個版本已經停用了', w: '目前版本 {ver} 被標記為停止支援。', y: '這個版本有嚴重問題。', s: ['點「去重新下載」拿最新版。'] },
      E10: { t: '離線快取沒裝好', w: 'Service Worker 註冊失敗：{detail}', y: '隱私模式或被系統清了快取。', s: ['聯網重新載入一次。', '確認沒禁用網站儲存。'] },
      E11: { t: '語言包缺了一塊', w: '目前語言（{lang}）詞條沒載全：{detail}', y: 'lang/ 目錄檔案缺失。', s: ['切一次別的語言再切回來。', '重新下載安裝包。'] },
      E12: { t: '網路資源都連不上', w: '市場 / 名錄的幾個源全部失敗：{detail}', y: '沒網、被攔，或來源同時掛了。', s: ['確認真的聯網了。', '換個網路再重試。'] },
      E13: { t: '系統 WebView 太舊', w: '目前 WebView 跑不動現在的介面。', y: '安卓 8 且從未更新過 WebView。', s: ['更新 Android System WebView。', '或用 Chrome 開 index.html。'] },
      E14: { t: '記憶體不夠用了', w: '處理過程中記憶體被打滿：{detail}', y: '大存檔、大 NBT、大結構預覽都吃記憶體。', s: ['關掉別的應用再重試。', '重新載入頁面立刻還記憶體。'] },
      E15: { t: '權限被拒絕了', w: '系統沒給這個操作需要的權限：{detail}', y: '讀寫檔案、存相簿都需要授權。', s: ['到系統設定給儲存權限。', '瀏覽器放行檔案權限。'] },
      E16: { t: '碰到一個沒預料到的錯誤', w: '{detail}', y: '不在已知清單裡，可能是新情況。', s: ['點「重試」看是否偶發。', '還重現就複製診斷資訊給我。'] },
      E17: { t: '轉換引擎沒下載下來', w: '存檔互轉要用的引擎下載失敗：{detail}', y: '這個版本不再把引擎打進安裝包，第一次用要連網拿一次。', s: ['換個網路再點「下載引擎」。', '還不行就換來源再試。', '不影響的話先「先不管」。'] },
      E18: { t: '引擎檔案校驗沒通過', w: '下下來的引擎和官方記錄對不上：{detail}', y: '多半是下載被中間環節改壞，或伺服器給了半截檔案。', s: ['點「重試」重新下載。', '還不過就換來源。'] },
      E19: { t: '手機空間不夠放引擎', w: '引擎解壓後要佔接近 100 MB，剛才寫不進去了。', y: '引擎解壓後接近 100 MB，空間緊會中途失敗。', s: ['清一點空間再來。', '用完點「刪除引擎」可立刻收回空間。'] },
      diagHead: 'MC工具箱診斷資訊', diagVer: '版本', diagUA: '系統', diagURL: '頁面', diagLang: '語言',
      diagStore: '本機儲存', diagSW: '離線快取', diagMiss: '缺失檔案', diagHist: '最近的錯誤'
    },
    en_US: {
      dialogTitle: 'Something went wrong', lblWhy: 'Why', lblDo: 'What to do',
      again: 'Next one', later: 'Ignore for now', copyDiag: 'Copy diagnostics', saveDiag: 'Save diagnostics',
      copied: 'Diagnostics copied', retry: 'Retry', reload: 'Reload', redownload: 'Download again',
      openFolder: 'Open download page', closeTip: 'Closing this message does not quit the app; other tools keep working.',
      count: '{n} more message(s) waiting',
      E01: { t: 'Application files are incomplete', w: 'Startup self-check could not find or open: {files}', y: 'Usually an interrupted download/unzip, a cleaner deleting files, or an incomplete archive.', s: ['Download a complete package again and keep the whole folder together.', 'On the web version press Ctrl+F5.', 'You can also ignore this and keep using what still works.'] },
      E02: { t: 'The interface never came up', w: 'No main screen after {sec} seconds.', y: 'A large script is slow or blocked (proxy, ad blocker, power saver).', s: ['Press Reload and try again.', 'Switch network, disable proxy/ad blocker.'] },
      E03: { t: 'The main program did not start', w: 'assets_app.js did not finish executing: {detail}', y: 'Missing or corrupted file, or a very old WebView.', s: ['Reload first.', 'Re-download the package.', 'Update Android System WebView.'] },
      E04: { t: 'Could not save — storage is full', w: 'The last save failed: the storage quota is used up.', y: 'Add-on packs are stored as base64; two large texture packs can fill it.', s: ['Delete unused profiles or packs.', 'Keep only the newest version of each pack.', 'Export important profiles to zip first.'] },
      E05: { t: 'Local data is corrupted', w: 'Saved data is not valid JSON, reading stopped halfway.', y: 'Usually a save interrupted by a crash. Your data was not wiped this time.', s: ['Retry once.', 'If it stays broken, reset and re-import a backup.'] },
      E06: { t: 'This pack is too large to store', w: 'Adding “{name}” would exceed the local cap (~{cap}).', y: 'Packs are stored as base64, roughly a third larger than the file.', s: ['Keep only the essential part of the pack.', 'Free space by removing other packs.'] },
      E07: { t: 'This archive cannot be read', w: 'Unpacking failed: {detail}', y: 'Not a zip, missing manifest.json, or a truncated download.', s: ['Check the extension is .mcpack / .mcaddon.', 'Export a fresh copy and retry.'] },
      E08: { t: 'Export / download failed', w: 'The file never reached the system: {detail}', y: 'The browser blocked the download, or there is no write permission / space.', s: ['Export again and allow downloads.', 'Try Chrome / Edge.'] },
      E09: { t: 'This version is retired', w: 'Version {ver} is marked as unsupported.', y: 'This build has a serious problem.', s: ['Download the latest beta.'] },
      E10: { t: 'Offline cache not installed', w: 'Service worker registration failed: {detail}', y: 'Private mode, or the cache was cleared.', s: ['Reload once while online.', 'Make sure site storage is allowed.'] },
      E11: { t: 'A language pack is incomplete', w: 'Strings for {lang} did not fully load: {detail}', y: 'A file under lang/ is missing or out of sync.', s: ['Switch language away and back.', 'Re-download the package.'] },
      E12: { t: 'No network source reachable', w: 'All market / registry sources failed: {detail}', y: 'Offline, blocked, or the sources are down.', s: ['Check that you are really online.', 'Try another network and retry.'] },
      E13: { t: 'System WebView is too old', w: 'This WebView cannot run the current interface.', y: 'Android 8 devices with a WebView older than Chrome 70.', s: ['Update Android System WebView.', 'Or open index.html in Chrome.'] },
      E14: { t: 'Out of memory', w: 'Memory was exhausted while working: {detail}', y: 'Big worlds, NBT and structure previews are memory hungry.', s: ['Close other apps and retry.', 'Reload the page to free memory.'] },
      E15: { t: 'Permission denied', w: 'The system refused the permission this action needs: {detail}', y: 'Reading/writing files needs authorisation, browsers may block it too.', s: ['Grant storage/file permission in system settings.', 'Allow file access in the browser.'] },
      E16: { t: 'An unexpected error occurred', w: '{detail}', y: 'Not in the known list; possibly new.', s: ['Retry to see whether it is transient.', 'If it repeats, copy diagnostics and send it over.'] },
      E17: { t: 'The converter engine did not download', w: 'Downloading the engine for world conversion failed: {detail}', y: 'This build no longer bundles the engine, so the first use needs one download.', s: ['Switch network and tap “Download engine” again.', 'If it keeps failing, switch source.', 'Otherwise choose “Not now”.'] },
      E18: { t: 'Engine file failed verification', w: 'The downloaded engine does not match the published checksum: {detail}', y: 'Usually a proxy or accelerator corrupted the file, or the server sent a partial one.', s: ['Tap retry; the broken file is deleted first.', 'Try another source.'] },
      E19: { t: 'Not enough space for the engine', w: 'The unpacked engine takes nearly 100 MB and the write failed.', y: 'Unpacked the engine is nearly 100 MB, and worlds need temp space too.', s: ['Free some space and retry.', 'Use “Delete engine” afterwards to get it back.'] },
      diagHead: 'MC Toolbox diagnostics', diagVer: 'Version', diagUA: 'System', diagURL: 'Page', diagLang: 'Language',
      diagStore: 'Local storage', diagSW: 'Offline cache', diagMiss: 'Missing files', diagHist: 'Recent errors'
    }
  };

  function lang() {
    try {
      var l = window.MCT_LANG && window.MCT_LANG.resolved && window.MCT_LANG.resolved();
      if (l && MSG[l]) return l;
    } catch (e) { }
    var s = '';
    try { s = String((window.MCBE_LANG && window.MCBE_LANG.current) || localStorage.getItem('mcbeLang') || navigator.language || 'zh_CN'); } catch (e2) { s = 'zh_CN'; }
    s = s.replace('-', '_');
    if (MSG[s]) return s;
    if (/^zh/i.test(s)) return /tw|hk|hant/i.test(s) ? 'zh_TW' : 'zh_CN';
    return 'en_US';
  }
  function pack() { return MSG[lang()] || MSG.zh_CN; }
  function txt(code, key) {
    var m = pack()[code];
    if (m && m[key] != null) return m[key];
    var f = MSG.zh_CN[code];
    return f && f[key] != null ? f[key] : '';
  }
  function fill(s, kv) {
    return String(s == null ? '' : s).replace(/\{(\w+)\}/g, function (all, k) {
      return kv && kv[k] != null ? String(kv[k]) : all;
    });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function form(s) { return fill(s, {}); }

  /* ---------------- 样式 ---------------- */
  var CSS = '' +
    ':host{all:initial}' +
    '.wrap{position:fixed;inset:0;z-index:2147483600;display:none;align-items:flex-end;justify-content:center;' +
    'padding:0 0 env(safe-area-inset-bottom,0px)}' +
    '.wrap.on{display:flex}' +
    '.scrim{position:absolute;inset:0;background:rgba(4,7,11,.62);backdrop-filter:blur(2px)}' +
    '.card{position:relative;width:100%;max-width:520px;margin:0 10px 10px;border-radius:16px;border:1px solid #3a2b2b;' +
    'background:#151b24;color:var(--fg,#e8edf5);font:13px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif;' +
    'box-shadow:0 24px 60px rgba(0,0,0,.5);max-height:82vh;display:flex;flex-direction:column;overflow:hidden}' +
    '.hd{display:flex;align-items:center;gap:9px;padding:13px 14px 9px;flex:0 0 auto}' +
    '.bdg{flex:0 0 auto;font:11px/1 ui-monospace,Menlo,monospace;padding:4px 7px;border-radius:6px;' +
    'background:rgba(196,74,74,.16);color:#ffb3b3;border:1px solid rgba(196,74,74,.42)}' +
    '.hd b{font-size:14.5px;line-height:1.4;flex:1 1 auto}' +
    '.x{border:0;background:transparent;color:var(--sub,#8b97a8);font-size:18px;line-height:1;padding:2px 6px;cursor:pointer}' +
    '.bd{padding:2px 14px 6px;overflow:auto;flex:1 1 auto}' +
    '.w{color:var(--fg,#dfe6f0);margin:0 0 8px}' +
    '.lbl{color:var(--sub,#8b97a8);font-size:11.5px;letter-spacing:.05em;margin:10px 0 3px}' +
    '.why{color:#aab6c6;margin:0}' +
    'ol{margin:6px 0 0;padding-left:19px;color:var(--fg2,#cfd8e4)}ol li{margin:3px 0}' +
    '.ft{display:flex;gap:8px;flex-wrap:wrap;padding:10px 14px 13px;flex:0 0 auto;border-top:1px solid var(--line3,#232b36)}' +
    '.b{border:1px solid var(--btnbd,#2f3a48);background:var(--badgebg,#1b2330);color:var(--fg2,#cdd7e3);border-radius:10px;padding:9px 13px;' +
    'font:12.5px/1 system-ui;cursor:pointer}.b:active{transform:scale(.98)}' +
    '.b.pri{border-color:var(--primary,#2f7df6);background:var(--primary,#2f7df6);color:#fff;font-weight:600}' +
    '.b.gh{background:transparent;color:var(--sub,#8b97a8);border-color:#2a323d}' +
    '.tip{color:#6f7d90;font-size:11.5px;margin:8px 0 0}' +
    '.files{font:11.5px/1.7 ui-monospace,Menlo,monospace;color:#ffc9c9;background:var(--logbg,#101720);border:1px solid #33272b;' +
    'border-radius:8px;padding:8px 10px;word-break:break-all;margin:4px 0 0}' +
    '.more{align-self:center;color:#7f8ca0;font-size:11.5px;padding:2px 6px 12px}' +
    '@media(max-width:420px){.card{margin:0 6px 6px;max-height:88vh}}';

  /* ---------------- DOM ---------------- */
  var host = null, root = null, wrap = null, card = null, badge = null, titleEl = null, bodyEl = null, footEl = null;

  function mount() {
    if (host && document.body.contains(host)) return;
    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'position:relative;z-index:2147483600';
    root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    root.innerHTML = '<style>' + CSS + '</style>' +
      '<div class="wrap"><div class="scrim"></div><div class="card" role="alertdialog" aria-live="assertive">' +
      '<div class="hd"><span class="bdg">MCT</span><b></b><button class="x" type="button" aria-label="x">×</button></div>' +
      '<div class="bd"></div><div class="ft"></div></div></div>';
    wrap = root.querySelector('.wrap');
    card = root.querySelector('.card');
    badge = root.querySelector('.bdg');
    titleEl = root.querySelector('.hd b');
    bodyEl = root.querySelector('.bd');
    footEl = root.querySelector('.ft');
    root.querySelector('.x').addEventListener('click', hide);
    root.querySelector('.scrim').addEventListener('click', hide);
    document.body.appendChild(host);
  }

  function hide() {
    if (wrap) wrap.classList.remove('on');
    openNow = null;
    if (queue.length) setTimeout(drain, 120);
  }
  function drain() {
    if (openNow || !queue.length) return;
    var next = queue.shift();
    render(next.code, next.opt);
  }

  /* ---------------- 渲染一条 ---------------- */
  function render(code, opt) {
    mount();
    opt = opt || {};
    var kv = {
      files: opt.files && opt.files.length ? '' : '—',
      detail: opt.detail || '—',
      name: opt.name || '—',
      cap: opt.cap || '6MB',
      sec: opt.sec || 12,
      ver: opt.ver || (window.MCT_APP_VER || '?'),
      lang: opt.lang || lang()
    };
    var ttl = txt(code, 't') || txt('E16', 't');
    var what = fill(txt(code, 'w') || txt('E16', 'w'), kv);
    var why = fill(txt(code, 'y'), kv);
    var steps = txt(code, 's') || [];
    badge.textContent = code;
    titleEl.textContent = ttl;

    var html = '<p class="w">' + esc(what) + '</p>';
    if (opt.files && opt.files.length) {
      html += '<div class="files">' + opt.files.map(function (f) { return esc(f); }).join('<br>') + '</div>';
    }
    if (why) html += '<div class="lbl">' + esc(pack().lblWhy || '') + '</div><p class="why">' + esc(why) + '</p>';
    if (steps.length) {
      html += '<div class="lbl">' + esc(pack().lblDo || '') + '</div><ol>' +
        steps.map(function (s) { return '<li>' + esc(fill(s, kv)) + '</li>'; }).join('') + '</ol>';
    }
    html += '<p class="tip">' + esc(pack().closeTip || '') + '</p>';
    bodyEl.innerHTML = html;
    bodyEl.scrollTop = 0;

    var B = pack();
    var acts = [];
    acts.push({ k: 'pri', label: opt.retryLabel || B.retry, fn: opt.onRetry || function () { location.reload(); } });
    if (code === 'E01' || code === 'E03' || code === 'E09') {
      acts.push({ k: '', label: B.redownload, fn: function () { openUrl(DL_URL); } });
    } else if (code === 'E10') {
      acts.push({ k: '', label: B.reload, fn: function () { location.reload(); } });
    }
    acts.push({ k: '', label: B.copyDiag, fn: function () { copyDiag(); } });
    acts.push({ k: 'gh', label: B.later, fn: hide });

    footEl.innerHTML = '';
    acts.forEach(function (a) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'b' + (a.k ? ' ' + a.k : '');
      btn.textContent = a.label;
      btn.addEventListener('click', function () { try { a.fn(); } catch (e) { } });
      footEl.appendChild(btn);
    });
    if (queue.length) {
      var more = document.createElement('div');
      more.className = 'more';
      more.textContent = fill(B.count, { n: queue.length });
      footEl.appendChild(more);
    }

    wrap.classList.add('on');
    openNow = code;
    shown[code] = Date.now();
    record(code, what);
  }

  function openUrl(u) {
    try {
      var a = document.createElement('a');
      a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { a.remove(); } catch (e) { } }, 1500);
    } catch (e) { }
  }

  function record(code, text) {
    history.push({ at: new Date().toISOString(), code: code, text: String(text || '').slice(0, 200) });
    if (history.length > 12) history.shift();
  }

  /* ---------------- 对外入口 ---------------- */
  /* show(code, opt)：code 见 MSG；同一码 8 秒内不重复弹 */
  function show(code, opt) {
    code = String(code || 'E16').toUpperCase();
    if (!MSG.zh_CN[code]) code = 'E16';
    var now = Date.now();
    if (shown[code] && now - shown[code] < 8000) return false;
    if (code === 'E01' && opt && opt.files && opt.files.length) lastMissing = opt.files.slice();
    if (openNow) { if (queue.length < 5) queue.push({ code: code, opt: opt }); return true; }
    render(code, opt || {});
    return true;
  }
  /* report(err)：把任意异常归类成一条提示 */
  function report(err, tag) {
    var e = err || {};
    var name = String(e.name || '');
    var msg = String(e.message || e || '');
    var code = 'E16';
    if (/QuotaExceeded|NS_ERROR_DOM_QUOTA|quota/i.test(name + ' ' + msg)) code = 'E04';
    else if (/SyntaxError/.test(name) && /JSON|Unexpected token/i.test(msg)) code = 'E05';
    else if (/out of memory|Array buffer allocation|RangeError.*length/i.test(name + ' ' + msg)) code = 'E14';
    else if (/SecurityError|NotAllowedError/.test(name)) code = 'E15';
    else if (/NetworkError|Failed to fetch|ERR_INTERNET/i.test(msg)) code = 'E12';
    else if (/SyntaxError/.test(name) && !/JSON/i.test(msg)) code = 'E03';
    else if (/Script error|is not defined|is not a function/i.test(msg)) code = 'E03';
    return show(code, { detail: (tag ? tag + ': ' : '') + (msg || name || 'error') });
  }

  function storeInfo() {
    try {
      var used = 0;
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        used += (k ? k.length : 0) + String(localStorage.getItem(k) || '').length;
      }
      return Math.round(used / 1024) + ' KB';
    } catch (e) { return '—'; }
  }

  function diagText(missing) {
    var B = pack();
    var ua = navigator.userAgent || '';
    var lines = [];
    lines.push('=== ' + (B.diagHead || 'diagnostics') + ' ===');
    lines.push(B.diagVer + ': ' + (window.MCT_APP_VER || '?'));
    lines.push(B.diagURL + ': ' + location.href);
    lines.push('protocol: ' + location.protocol);
    lines.push(B.diagUA + ': ' + ua);
    lines.push(B.diagLang + ': ' + lang());
    lines.push(B.diagStore + ': ' + storeInfo());
    lines.push(B.diagSW + ': ' + (navigator.serviceWorker && navigator.serviceWorker.controller ? 'controlled' : 'none') +
      ' / ' + ('serviceWorker' in navigator ? 'supported' : 'unsupported'));
    if (missing && missing.length) lines.push(B.diagMiss + ': ' + missing.join(', '));
    lines.push('devicePixelRatio: ' + (window.devicePixelRatio || 1) + ' / viewport: ' + window.innerWidth + 'x' + window.innerHeight);
    if (history.length) {
      lines.push('--- ' + (B.diagHist || 'recent') + ' ---');
      history.slice(-6).forEach(function (h) { lines.push(h.at + '  ' + h.code + '  ' + h.text); });
    }
    return lines.join('\n');
  }

  function copyDiag() {
    var s = diagText(lastMissing);
    var done = function () { toastLocal(pack().copied); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(s).then(done, function () { fallbackCopy(s, done); });
    } else fallbackCopy(s, done);
  }
  function toastLocal(msg) {
    try {
      if (window.MCTToast) { window.MCTToast(msg); return; }
    } catch (e) { }
    try {
      var d = document.createElement('div');
      d.textContent = msg;
      d.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:2147483647;' +
        'background:var(--primary,#2f7df6);color:#fff;padding:9px 14px;border-radius:10px;font:12.5px/1.4 system-ui;max-width:82vw;text-align:center';
      document.body.appendChild(d);
      setTimeout(function () { try { d.remove(); } catch (e2) { } }, 2200);
    } catch (e3) { }
  }
  function fallbackCopy(s, done) {
    try {
      var ta = document.createElement('textarea');
      ta.value = s;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { }
      ta.remove();
      if (ok) { done(); return; }
    } catch (e2) { }
    try {
      var blob = new Blob([s], { type: 'text/plain' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = 'mctoolbox-diagnostics.txt'; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 2000);
    } catch (e3) { }
  }

  /* ---------------- 启动自检：内部文件在不在 ---------------- */
  /* 这些文件缺任何一个，对应的功能就是死的；列出来的顺序按「缺了最先崩」排 */
  var CRITICAL = [
    'style.css',
    'js/prefs.js',
    'js/app-version.js',
    'js/console-cmd.js',
    'js/server-panel.js',
    'assets_app.js',
    'lang/loader.js',
    'js/i18n-extra.js',
    'js/ext/jszip.min.js',
    'js/pwa.js',
    'js/market.js'
  ];

  function shortUrl(u) {
    var base = String(location.origin || '');
    return String(u || '').split('?')[0].split('#')[0].replace(base, '').replace(/^\//, '');
  }

  function probe(url) {
    return fetch(url + '?probe=' + Date.now(), { method: 'GET', cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) return { url: url, bad: 'HTTP ' + r.status };
        var ct = String(r.headers.get('content-type') || '');
        /* 静态服务器 404 兜底常返回 200 + HTML，这种情况要算缺失 */
        if (/text\/html/i.test(ct) && /\.(js|css)$/i.test(url)) return { url: url, bad: '404→HTML' };
        return { url: url, ok: true };
      })
      .catch(function () { return { url: url, skip: true }; });
  }

  function selfCheck(extra) {
    if (!/^https?:$/.test(location.protocol)) return Promise.resolve([]);
    var list = CRITICAL.concat(extra || []);
    return Promise.all(list.map(probe)).then(function (rows) {
      var miss = rows.filter(function (r) { return r.bad; }).map(function (r) {
        return shortUrl(r.url) + '  (' + r.bad + ')';
      });
      if (miss.length) {
        lastMissing = miss;
        show('E01', { files: miss, detail: miss.join(', ') });
      }
      return miss;
    });
  }

  /* ---------------- 全局兜底 ---------------- */
  function classifyGlobal(ev) {
    var msg = String((ev && ev.message) || '');
    if (/Script error\.?$/.test(msg)) {
      /* 跨域脚本报错看不到详情，只能给通用提示，不去猜 */
      return show('E03', { detail: 'Script error（跨域脚本，详情被浏览器隐藏）' });
    }
    return report(ev && (ev.error || ev), 'window.onerror');
  }

  function guard() {
    if (inited) return;
    inited = true;
    window.addEventListener('error', function (ev) {
      try {
        /* 资源加载失败（img/script）不带 message，走另一条路 */
        if (ev && ev.target && ev.target !== window && ev.target.tagName) {
          var tag = String(ev.target.tagName).toLowerCase();
          if (tag === 'script' || tag === 'link') {
            var u = shortUrl(ev.target.src || ev.target.href || '(unknown)');
            return show('E01', { files: [u], detail: u });
          }
          return;
        }
        classifyGlobal(ev);
      } catch (e) { }
    }, true);
    window.addEventListener('unhandledrejection', function (ev) {
      try {
        var r = ev && ev.reason;
        if (r && r.name === 'AbortError') return;   /* 主动取消不算错 */
        report(r, 'promise');
      } catch (e) { }
    });
  }

  /* 启动 watchdog：一段时间后主界面还没起来，给一条能看懂的提示，而不是白屏 */
  function watchdog(sec) {
    sec = sec || 12;
    setTimeout(function () {
      var ok = false;
      try {
        var mask = document.getElementById('mctUl');
        ok = !!(window.MCT_APP_VER || (mask && !mask.classList.contains('on')));
        if (mask && mask.classList.contains('on')) {
          /* 遮罩还在但主脚本已加载 —— 只是慢，不算故障 */
          ok = !!window.MCT_APP_VER;
        }
      } catch (e) { }
      if (!ok) show('E02', { sec: sec, retryLabel: pack().reload });
    }, sec * 1000);
  }

  /* ---------------- API ---------------- */
  window.MCTErr = {
    __inited: true,
    version: VERSION,
    codes: ['E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08', 'E09', 'E10', 'E11', 'E12', 'E13', 'E14', 'E15', 'E16', 'E17', 'E18', 'E19'],
    show: show,
    report: report,
    hide: hide,
    guard: guard,
    selfCheck: selfCheck,
    watchdog: watchdog,
    diag: function (missing) { return diagText(missing || lastMissing); },
    copyDiag: copyDiag,
    critical: CRITICAL.slice(),
    history: function () { return history.slice(); },
    /* 给别的模块用的小工具 */
    storage: function (err) { return show('E04', { detail: String((err && err.message) || err || '') }); },
    zip: function (err) { return show('E07', { detail: String((err && err.message) || err || '') }); },
    save: function (err) { return show('E08', { detail: String((err && err.message) || err || '') }); }
  };


  /* ---------------- 说明页：这 16 条到底什么时候会出现 ---------------- */
  var helpHost = null, helpRoot = null, helpMask = null;

  function buildHelp() {
    if (helpHost && document.body.contains(helpHost)) return;
    helpHost = document.createElement('div');
    helpHost.id = 'mctErrHelpHost';
    helpRoot = helpHost.attachShadow ? helpHost.attachShadow({ mode: 'open' }) : helpHost;
    helpRoot.innerHTML = '<style>' + CSS.replace(':host{all:initial}', '') +
      '.wrap{position:fixed;inset:0;z-index:2147483060;background:var(--bg2,#0b0f15);display:none;flex-direction:column;' +
      'align-items:stretch;justify-content:flex-start;color:var(--fg,#e8edf5);font:13px/1.55 system-ui,-apple-system,sans-serif}' +
      '.wrap.on{display:flex}' +
      '.hd2{display:flex;align-items:center;gap:8px;padding:12px;border-bottom:1px solid var(--line,#2c3340);background:var(--modalbg,#161d27);' +
      'padding-top:calc(12px + env(safe-area-inset-top,0px))}.hd2 b{font-size:14px;flex:1 1 auto}' +
      '.hd2 button{border:1px solid var(--line,#2c3340);background:transparent;color:var(--fg2,#c7d0dd);border-radius:8px;padding:7px 12px;font:12px/1 system-ui}' +
      '.bd2{flex:1 1 auto;overflow:auto;overflow-x:hidden;padding:12px 16px 20px;max-width:760px;margin:0 auto;width:100%;box-sizing:border-box;word-break:break-word}' +
      '.row{border:1px solid #232d3b;border-radius:11px;background:#111823;padding:11px 12px;margin:0 0 9px}' +
      '.row .c{font:11px/1 ui-monospace,Menlo,monospace;color:#ffb3b3;background:rgba(196,74,74,.14);' +
      'border:1px solid rgba(196,74,74,.35);padding:3px 6px;border-radius:5px;margin-right:7px}' +
      '.row b{font-size:13.5px}.row p{margin:6px 0 0;color:#9dabbd;font-size:12.5px}' +
      '.bar{display:flex;gap:8px;padding:10px 12px;border-top:1px solid var(--line3,#232b36);flex-wrap:wrap}' +
      '.bar button{flex:1 1 auto;border:1px solid var(--btnbd,#2f3a48);background:var(--badgebg,#1b2330);color:var(--fg2,#cdd7e3);border-radius:10px;padding:10px;' +
      'font:12.5px/1 system-ui}.bar button.pri{border-color:var(--primary,#2f7df6);background:var(--primary,#2f7df6);color:#fff;font-weight:600}' +
      '</style>' +
      '<div class="wrap"><div class="hd2"><b></b><button class="x" type="button"></button></div>' +
      '<div class="bd2"></div><div class="bar">' +
      '<button class="pri" data-a="test" type="button"></button>' +
      '<button data-a="diag" type="button"></button>' +
      '<button data-a="clear" type="button"></button></div></div>';
    helpMask = helpRoot.querySelector('.wrap');
    var B = pack();
    helpRoot.querySelector('.hd2 b').textContent = '故障提示一览（' + (window.MCT_APP_VER || '') + '）';
    helpRoot.querySelector('.x').textContent = '关闭';
    helpRoot.querySelector('[data-a="test"]').textContent = '试弹一条（E16）';
    helpRoot.querySelector('[data-a="diag"]').textContent = B.copyDiag;
    helpRoot.querySelector('[data-a="clear"]').textContent = '清空错误记录';
    helpRoot.querySelector('.x').addEventListener('click', function () { helpMask.classList.remove('on'); });
    helpRoot.querySelector('.bar').addEventListener('click', function (e) {
      var a = e.target && e.target.getAttribute ? e.target.getAttribute('data-a') : null;
      if (a === 'test') show('E16', { detail: '这是一条手动触发的示例，用于检查提示面板的样子' });
      if (a === 'diag') copyDiag();
      if (a === 'clear') { history.length = 0; toastLocal('已清空'); }
    });
    paintHelp();
    document.body.appendChild(helpHost);
  }

  function paintHelp() {
    var bd = helpRoot.querySelector('.bd2');
    var sample = { files: 'js/server-panel.js', detail: 'Unexpected token', name: '材质包.mcpack', cap: '6MB', sec: 12, ver: window.MCT_APP_VER || '' };
    var list = window.MCTErr.codes.map(function (c) {
      var t = txt(c, 't');
      var w = fill(txt(c, 'w'), sample);
      return '<div class="row"><span class="c">' + c + '</span><b>' + esc(t) + '</b><p>' + esc(w) + '</p></div>';
    }).join('');
    bd.innerHTML = '<p style="color:var(--fg2,#93a0b4);margin:0 0 10px;font-size:12.5px">' +
      '这些提示会在对应故障发生时自动弹出（同一条 8 秒内不重复）。关掉提示不会退出软件。' +
      '<br>下面是全部 ' + window.MCTErr.codes.length + ' 条。</p>' + list;
  }

  function openHelp() {
    buildHelp();
    if (!helpHost.isConnected) document.body.appendChild(helpHost);
    helpMask.classList.add('on');
    return null;
  }

  function registerHelp() {
    if (!window.MCTConsole || !window.MCTConsole.register) return false;
    try {
      window.MCTConsole.register('errhelp', {
        name: ['故障提示', '故障提示', 'Error messages'],
        group: 'dev',
        open: openHelp,
        probe: function () { return !!(helpMask && helpMask.classList.contains('on')); }
      });
      return true;
    } catch (e) { return false; }
  }
  var tries = 0;
  (function waitConsole() {
    if (registerHelp()) return;
    if (++tries > 40) return;
    setTimeout(waitConsole, 250);
  })();

  window.MCTErr.openHelp = openHelp;
  window.MCTErr.helpRegistered = registerHelp;

  guard();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      selfCheck();
      watchdog(12);
    });
  } else {
    selfCheck();
    watchdog(12);
  }
})();
