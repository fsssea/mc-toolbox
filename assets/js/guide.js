/* MC工具箱 · 使用指导 (MC Toolbox · how-to guide)

   1.3.0-beta17：右上角加一个「指导」按钮。点开就是一页一页的人话说明，
   一页讲一件事，讲完可以点「带我去」直接跳到那个界面。不联网、不打断手上的活。

   (1.3.0-beta17 adds a "Guide" button in the header: a page-by-page plain-language
   walkthrough of every main feature, each page with a "take me there" shortcut.) */
(function () {
  'use strict';
  if (window.MCTGuide && window.MCTGuide.__inited) return;

  var host = document.createElement('div');
  host.id = 'mctGuideHost';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  var ORDER = ['start', 'load', 'edit', 'l10n', 'world', 'tools', 'cmd', 'server', 'conv', 'help'];

  /* 「带我去」：用控制台的 /jump 打开对应界面，不重复实现一套跳转 */
  var GO = {
    load: '/jump home',
    edit: '/jump home',
    l10n: '/jump localize',
    world: '/jump map',
    tools: '/jump hub',
    cmd: '/jump console',
    server: '/jump server',
    conv: '/jump converter',
    help: '/jump errhelp'
  };

  /* 这些界面没包就没东西看，先提示选包 (these screens are empty until a pack is loaded) */
  var NEED_PACK = { world: 1 };
  function hasPack() {
    try { return !!(window.MCStudio && window.MCStudio.archive); } catch (e) { return false; }
  }

  var TXT = {
    zh_CN: {
      title: '使用指导', tag: 'guide', close: '关闭',
      prev: '上一步', next: '下一步', finish: '知道了，开用', go: '带我去',
      page: '第 %s / %s 页', hint: '左右滑动也能翻页', needPack: '先在主页选一个包，这里才有东西看。',
      ch: {
        start: {
          n: '先认识一下',
          lead: '这是个纯离线的小工具：拆包、改包、看世界、查资料、开服务器，一个软件全包了。',
          steps: [
            '装好就能用，全程不联网（只有「存档互转」第一次要下引擎）。',
            '手机、电脑、浏览器跑的是同一套界面，看着一样。',
            '常用的东西都在主页和下排按钮里，找不到就按这个指导一页页看。'
          ],
          tip: '不想看字也行：翻到哪页看不懂，就点那页的「带我去」，直接摸一遍。'
        },
        load: {
          n: '第一步：把包放进来',
          lead: '所有操作都是围绕一个包来的，所以先把包放进来。',
          steps: [
            '点「选择文件」选包。手机里文件难找就点「应用存储」，从软件自己的目录里翻。',
            '支持 .mcpack / .mcaddon / .mcworld / .mctemplate / .mcstructure / .zip。',
            '放进来后左边是文件树：点文件夹展开，点文件看内容。默认只展开一层，是故意的——大包一次全展开会卡半天。'
          ],
          tip: '手里的包是压缩包也没事，直接丢进来，它自己认。'
        },
        edit: {
          n: '改包里的东西',
          lead: '文件树右边就是编辑器，看见什么改什么。',
          steps: [
            '顶部一排放着：重命名、删除、新建文件、新建文件夹、导出 / 另存。',
            '改完一定要点「导出 / 另存」，导出的是一个新包；原始文件不会被动。',
            '编辑器里按 Ctrl+S 是存进包内，不是存到手机里——最后还是要导出才算拿到手。'
          ],
          tip: '手抖改坏了别慌：只要没导出，关掉重进就是原样。'
        },
        l10n: {
          n: '汉化附加包',
          lead: '别人做的英文包，想让它在中文界面里显示中文，用这两个按钮。',
          steps: [
            '选中包点「附加包汉化」：把 en_US 的文本写一份中文的进 lang 目录。',
            '点「译名修正」：把方块、物品的原始 ID 换成官方译名，界面上不再露 raw id。',
            '新版本的方块也不用等更新：译名是运行时从官方仓库取的，新方块也能认出来。'
          ]
        },
        world: {
          n: '看世界：地图 / 玩家 / 统计',
          lead: '这三个都是「看」的，不改东西，放心点。',
          steps: [
            '「世界观看」出地形俯视图，能对着坐标找地方。',
            '「玩家数据」看背包、经验、位置，表格一样直观。',
            '「世界统计」数方块、看实体分布，判断这个存档是啥规模。'
          ],
          tip: '真要动手改之前，先「导出 / 另存」备份一份，这是唯一不会后悔的操作。'
        },
        tools: {
          n: '工具中心和知识讲解',
          lead: '两排按钮，一个是干活的，一个是查资料的。',
          steps: [
            '「工具中心」里二十多个离线小工具：贴图生成、皮肤制作、完整 NBT、种子地图、结构编辑等等。',
            '「知识讲解」是查东西用的：指令、食物、武器装备、方块、生物、附魔。',
            '两个都不联网，飞机上也能用。'
          ]
        },
        cmd: {
          n: '控制台：一句话跳到任何界面',
          lead: '不想一层层点？直接在控制台敲指令。',
          steps: [
            '输入 /jump 加界面的英文 ID，比如 /jump map 就直接开「世界观看」。',
            '只认英文 ID；打 /help 能看到全部 ID 和它们对应哪个界面。',
            '这条是给「公共对象」准备的：任何界面都能被指令直接叫出来，不用手动找。'
          ],
          tip: '记不住 ID 就输 /，会弹出候选，边打边筛。'
        },
        server: {
          n: '开服务器',
          lead: '「服务器」面板里能建档案、管权限、装附加包，最后导出一份配置包，丢到服务端就能开。',
          steps: [
            '新建要填服务器名、端口、最低客户端版本。最低版本必须填，而且只能往上调、不能降级——低了老客户端进来会崩或者渲染不出来。',
            '服务器名会查重：公共名录连得上时跨用户查，撞名会直接提示换一个，免得客户端拉到名字对不上的服。离线下也能建，只是这次不查重。',
            '建完点导出，拿到一份 zip：按里面说明解压进服务端目录，再在游戏里输地址就能进。',
            '权限分三档：OP、普通、访客，谁是哪档随时改；还能直接改游戏内的世界设置。',
            '装包只收 .mcpack：同 UUID 高版本会自动盖掉低版本，但不允许退级。.mcaddon 也能导，里面几个包就按游戏规则全装进去。',
            '不想让玩家自己装：开「强制安装服务器资源包 / 行为包」。删包是从客户端彻底删，不是藏起来。'
          ],
          tip: '服务器这块最怕「以为建好了其实没生效」，导出后按步骤解压、进游戏连一次再算完。'
        },
        conv: {
          n: '存档互转（要下引擎）',
          lead: '基岩版和 Java 版的地形互相转，方块和方块实体都带走，实体和背包不迁。',
          steps: [
            '第一次点会下引擎：32 位约 72 MB、64 位约 60 MB，解开占约 100 MB。',
            '下载一次长期有效。空间紧张就点「删除引擎」，删了不影响别的功能，下次用再下。',
            '目标版本从 Java 1.16.5 到 1.21.11、基岩 1.21.50 到 1.26.50 都能选。'
          ],
          tip: '转换前把存档复制一份，转坏了还有原件。单个文件建议别超过 60 MB。'
        },
        help: {
          n: '出问题了怎么办',
          lead: '软件里的报错都不是代码堆栈，是一句人话加一个错误码。',
          steps: [
            '看到提示先看第一行：它直接说清了是什么事、该怎么办。',
            '「复制诊断信息」可以把现场贴给作者，比描述半天有用。',
            '「故障提示一览」能查全部错误码（E01 到 E19）是什么意思。',
            '关掉提示不会退出软件，别的功能照常能用。'
          ]
        }
      }
    },
    zh_TW: {
      title: '使用指導', tag: 'guide', close: '關閉',
      prev: '上一步', next: '下一步', finish: '知道了，開始用', go: '帶我去',
      page: '第 %s / %s 頁', hint: '左右滑動也能翻頁', needPack: '先在主頁選一個包，這裡才有東西看。',
      ch: {
        start: {
          n: '先認識一下',
          lead: '這是個純離線的小工具：拆包、改包、看世界、查資料、開伺服器，一個軟體全包了。',
          steps: [
            '裝好就能用，全程不連網（只有「存檔互轉」第一次要下引擎）。',
            '手機、電腦、瀏覽器跑的是同一套介面，看起來一樣。',
            '常用的東西都在主頁和下排按鈕裡，找不到就照這個指導一頁頁看。'
          ],
          tip: '不想看字也行：哪頁看不懂就點那頁的「帶我去」，直接摸一遍。'
        },
        load: {
          n: '第一步：把包放進來',
          lead: '所有操作都是圍著一個包來的，所以先把包放進來。',
          steps: [
            '點「選擇檔案」選包。手機裡檔案難找就點「應用儲存」，從軟體自己的目錄裡翻。',
            '支援 .mcpack / .mcaddon / .mcworld / .mctemplate / .mcstructure / .zip。',
            '放進來後左邊是檔案樹：點資料夾展開，點檔案看內容。預設只展開一層是故意的——大包一次全開會卡。'
          ],
          tip: '手裡的包是壓縮檔也沒事，直接丟進來，它自己認。'
        },
        edit: {
          n: '改包裡的東西',
          lead: '檔案樹右邊就是編輯器，看見什麼改什麼。',
          steps: [
            '頂部一排放著：重新命名、刪除、新建檔案、新建資料夾、匯出 / 另存。',
            '改完一定要點「匯出 / 另存」，匯出的是一個新包；原始檔案不會被動。',
            '編輯器裡按 Ctrl+S 是存進包內，不是存到手機裡——最後還是要匯出才算拿到手。'
          ],
          tip: '手抖改壞了別慌：只要沒匯出，關掉重進就是原樣。'
        },
        l10n: {
          n: '漢化附加包',
          lead: '別人做的英文包，想讓它在中文介面顯示中文，用這兩個按鈕。',
          steps: [
            '選中包點「附加包漢化」：把 en_US 的文字寫一份中文的進 lang 目錄。',
            '點「譯名修正」：把方塊、物品的原始 ID 換成官方譯名，介面不再露 raw id。',
            '新版本的方塊也不用等更新：譯名是執行時從官方倉庫取的。'
          ]
        },
        world: {
          n: '看世界：地圖 / 玩家 / 統計',
          lead: '這三個都是「看」的，不改東西，放心點。',
          steps: [
            '「世界觀看」出地形俯視圖，能對著座標找地方。',
            '「玩家資料」看背包、經驗、位置，表格一樣直觀。',
            '「世界統計」數方塊、看實體分布，判斷這個存檔是啥規模。'
          ],
          tip: '真要動手改之前，先「匯出 / 另存」備份一份。'
        },
        tools: {
          n: '工具中心和知識講解',
          lead: '兩排按鈕，一個是幹活的，一個是查資料的。',
          steps: [
            '「工具中心」裡二十多個離線小工具：貼圖生成、外觀製作、完整 NBT、種子地圖、結構編輯等等。',
            '「知識講解」是查東西用的：指令、食物、武器裝備、方塊、生物、附魔。',
            '兩個都不連網，飛機上也能用。'
          ]
        },
        cmd: {
          n: '控制台：一句話跳到任何介面',
          lead: '不想一層層點？直接在控制台敲指令。',
          steps: [
            '輸入 /jump 加介面的英文 ID，比如 /jump map 就直接開「世界觀看」。',
            '只認英文 ID；打 /help 能看到全部 ID 和它們對應哪個介面。',
            '這條是給「公共對象」準備的：任何介面都能被指令直接叫出來。'
          ],
          tip: '記不住 ID 就輸 /，會彈出候選，邊打邊篩。'
        },
        server: {
          n: '開伺服器',
          lead: '「伺服器」面板裡能建檔案、管權限、裝附加包，最後匯出一份設定包，丟到伺服器端就能開。',
          steps: [
            '新建要填伺服器名、連接埠、最低客戶端版本。最低版本必須填，而且只能往上調、不能降級。',
            '伺服器名會查重：公共名錄連得上時跨使用者查，撞名會直接提示換一個。離線下也能建，只是這次不查重。',
            '建完點匯出，拿到一份 zip：照裡面說明解壓進伺服器端目錄，再在遊戲裡輸位址就能進。',
            '權限分三檔：OP、普通、訪客，誰是哪檔隨時改；還能直接改遊戲內的世界設定。',
            '裝包只收 .mcpack：同 UUID 高版本會自動蓋掉低版本，但不允許退級。.mcaddon 也能匯入。',
            '不想讓玩家自己裝：開「強制安裝伺服器資源包 / 行為包」。刪包是從客戶端徹底刪。'
          ],
          tip: '匯出後照步驟解壓、進遊戲連一次，再算完成。'
        },
        conv: {
          n: '存檔互轉（要下引擎）',
          lead: '基岩版和 Java 版的地形互相轉，方塊和方塊實體都帶走，實體和背包不遷。',
          steps: [
            '第一次點會下引擎：32 位約 72 MB、64 位約 60 MB，解開佔約 100 MB。',
            '下載一次長期有效。空間緊張就點「刪除引擎」，下次用再下。',
            '目標版本從 Java 1.16.5 到 1.21.11、基岩 1.21.50 到 1.26.50 都能選。'
          ],
          tip: '轉換前把存檔複製一份。單一檔案建議別超過 60 MB。'
        },
        help: {
          n: '出問題了怎麼辦',
          lead: '軟體裡的報錯都不是程式堆疊，是一句人話加一個錯誤碼。',
          steps: [
            '看到提示先看第一行：它直接說清了是什麼事、該怎麼辦。',
            '「複製診斷資訊」可以把現場貼給作者。',
            '「故障提示一覽」能查全部錯誤碼（E01 到 E19）是什麼意思。',
            '關掉提示不會退出軟體，別的功能照常能用。'
          ]
        }
      }
    },
    en_US: {
      title: 'Guide', tag: 'guide', close: 'Close',
      prev: 'Back', next: 'Next', finish: 'Got it, start', go: 'Take me there',
      page: 'Page %s / %s', hint: 'swipe left/right to turn pages', needPack: 'Load a pack on the home screen first.',
      ch: {
        start: {
          n: 'What this is',
          lead: 'A fully offline toolbox: open packs, edit packs, look at worlds, read references, host a server — all in one app.',
          steps: [
            'Works right after install, no network needed (only world conversion downloads an engine once).',
            'Phone, desktop and browser run the very same interface.',
            'Everything lives on the home screen and the button rows; if you get lost, keep reading this guide.'
          ],
          tip: 'Short on patience? Tap "Take me there" on a page and poke around instead.'
        },
        load: {
          n: 'Step one: get a pack in',
          lead: 'Everything is about one pack, so load one first.',
          steps: [
            'Tap "Choose file". Hard to find on the phone? Tap "App storage" to browse the app folder.',
            'Accepts .mcpack / .mcaddon / .mcworld / .mctemplate / .mcstructure / .zip.',
            'The left side is the file tree: tap a folder to expand, tap a file to view. Only one level opens by default on purpose — expanding a big pack all at once will freeze.'
          ],
          tip: 'A zipped pack is fine — just drop it in, it detects the type itself.'
        },
        edit: {
          n: 'Editing inside the pack',
          lead: 'The editor sits next to the tree; what you see is what you edit.',
          steps: [
            'The toolbar holds rename, delete, new file, new folder, export / save as.',
            'Always hit "Export / save as": you get a new pack, the original is untouched.',
            'Ctrl+S writes into the in-memory pack, not onto your phone — you still have to export to keep it.'
          ],
          tip: 'Broke something? If you have not exported, close and reopen: the original is intact.'
        },
        l10n: {
          n: 'Localizing add-ons',
          lead: 'Two buttons turn someone else\u2019s English pack into a Chinese one.',
          steps: [
            '"Add-on localization" writes a Chinese copy of the en_US strings into the lang folder.',
            '"Name fixes" swaps raw block / item IDs for official translated names.',
            'Blocks added in newer game versions work too: names are fetched from the official repo at runtime.'
          ]
        },
        world: {
          n: 'World view / players / stats',
          lead: 'These three only look, they never change anything.',
          steps: [
            '"World view" draws a top-down map you can line up with coordinates.',
            '"Player data" shows inventory, XP and position in a readable table.',
            '"World stats" counts blocks and entities so you know how big the world is.'
          ],
          tip: 'Before any real edit, export / save as a backup first.'
        },
        tools: {
          n: 'Tool hub and knowledge',
          lead: 'Two rows: one does work, one answers questions.',
          steps: [
            'The tool hub holds over twenty offline tools: texture studio, skin studio, full NBT editor, seed map, structure editor and more.',
            'Knowledge covers commands, food, weapons and armour, blocks, mobs, enchantments.',
            'Both are offline, they work on a plane.'
          ]
        },
        cmd: {
          n: 'Console: jump anywhere in one line',
          lead: 'Skip the tapping and type a command instead.',
          steps: [
            'Type /jump plus the screen\u2019s English ID, e.g. /jump map opens World view.',
            'Only English IDs are accepted; /help lists every ID and the screen it opens.',
            'This is the shared entry point: any screen can be called directly by command.'
          ],
          tip: 'Cannot recall an ID? Just type / and pick from the list.'
        },
        server: {
          n: 'Hosting a server',
          lead: 'The server panel builds a profile, manages permissions and packs, then exports a config bundle you drop into the server folder.',
          steps: [
            'Creating asks for a name, a port and the minimum client version. That version is mandatory and may only go up, never down.',
            'The name is checked against the public registry when reachable: a duplicate asks you to pick another. Offline still works, just without the cross-user check.',
            'Export gives you a zip: unpack it into the server directory as described inside, then join by address in game.',
            'Permissions come in three tiers: OP, member, visitor; editable any time. World settings are editable too.',
            'Packs: .mcpack only, same UUID with a higher version replaces the lower one, downgrades are refused. .mcaddon imports every pack inside it.',
            'To stop players installing things themselves, force-install the server resource / behaviour packs. Deleting a pack removes it from the client for real.'
          ],
          tip: 'Unpack, then join once from the game before you call it done.'
        },
        conv: {
          n: 'World conversion (needs the engine)',
          lead: 'Bedrock terrain to Java and back, blocks and block entities included; entities and inventories stay.',
          steps: [
            'The first open downloads the engine: about 72 MB on 32-bit, 60 MB on 64-bit, roughly 100 MB unpacked.',
            'One download lasts. Short on space? "Delete engine" frees it, other features keep working, it re-downloads next time.',
            'Targets range from Java 1.16.5 to 1.21.11 and Bedrock 1.21.50 to 1.26.50.'
          ],
          tip: 'Copy the world first. Keep single files under about 60 MB.'
        },
        help: {
          n: 'When something goes wrong',
          lead: 'Errors are plain sentences plus a code, never a stack trace.',
          steps: [
            'Read the first line: it says what happened and what to do.',
            '"Copy diagnostics" gives the author the exact context.',
            'The fault list explains every code, E01 through E19.',
            'Dismissing a message never quits the app; everything else keeps working.'
          ]
        }
      }
    }
  };

  var CSS = '' +
    '*{box-sizing:border-box}' +
    '.gmask{position:fixed;inset:0;z-index:2147483072;background:var(--bg,#0b0f15);display:none;' +
    'flex-direction:column;color:var(--fg,#e8edf5);font:13px/1.6 system-ui,-apple-system,sans-serif}' +
    '.gmask.on{display:flex}' +
    '.ghead{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:11px 12px;' +
    'padding-top:calc(11px + env(safe-area-inset-top,0px));border-bottom:1px solid #2c3340;background:#161d27}' +
    '.ghead b{font-size:14px}.ghead .tag{font:11px/1 ui-monospace,Menlo,monospace;padding:3px 7px;border-radius:6px;' +
    'background:rgba(47,125,246,.16);color:#9dc0ff;border:1px solid rgba(47,125,246,.32)}' +
    '.ghead .sp{flex:1 1 auto}' +
    '.ghead button{border:1px solid #2c3340;background:transparent;color:#c7d0dd;border-radius:8px;' +
    'padding:7px 12px;font:12px/1 system-ui;cursor:pointer}' +
    '.chips{flex:0 0 auto;display:flex;gap:6px;overflow:auto;padding:9px 12px;border-bottom:1px solid #232b37;' +
    'background:#0f141b;scrollbar-width:none}.chips::-webkit-scrollbar{display:none}' +
    '.chips button{flex:0 0 auto;border:1px solid #2c3340;background:#161d27;color:#9aa8bb;border-radius:999px;' +
    'padding:6px 11px;font:12px/1 system-ui;cursor:pointer;white-space:nowrap}' +
    '.chips button.on{border-color:#2f7df6;background:rgba(47,125,246,.18);color:#cfe1ff}' +
    '.gbody{flex:1 1 auto;overflow:auto;-webkit-overflow-scrolling:touch;padding:14px 12px 18px;' +
    'max-width:820px;margin:0 auto;width:100%}' +
    '.gcard{border:1px solid #2c3340;border-radius:14px;background:#121821;padding:14px}' +
    '.gno{font:11px/1 ui-monospace,Menlo,monospace;color:#7f8ea4;letter-spacing:.08em}' +
    '.gcard h3{margin:6px 0 8px;font-size:17px}' +
    '.glead{margin:0 0 10px;color:#cfe1f5;font-size:13.5px}' +
    '.gcard ol{margin:0;padding-left:20px;color:#b9c5d4}' +
    '.gcard li{margin:7px 0}' +
    '.gtip{margin:11px 0 0;padding:9px 11px;border-radius:10px;border:1px solid #a9822f;' +
    'background:rgba(169,130,47,.12);color:#f0d493;font-size:12.5px}' +
    '.grow{display:flex;gap:8px;margin-top:11px;flex-wrap:wrap}' +
    '.gbtn{border:1px solid #2c3340;background:#161d27;color:#c7d0dd;border-radius:9px;padding:9px 13px;' +
    'font:12.5px/1 system-ui;cursor:pointer}.gbtn.pri{border-color:#2f7df6;background:#2f7df6;color:#fff;font-weight:600}' +
    '.gbtn.go{border-color:#2f8f6a;background:rgba(47,143,106,.16);color:#9fe6c4}' +
    '.gfoot{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:9px 12px;' +
    'padding-bottom:calc(9px + env(safe-area-inset-bottom,0px));border-top:1px solid #2c3340;background:#161d27}' +
    '.gfoot .sp{flex:1 1 auto}.gfoot .pg{font-size:12px;color:#8b98ab}' +
    '.gfoot button{border:1px solid #2c3340;background:#101720;color:#c7d0dd;border-radius:9px;' +
    'padding:9px 14px;font:12.5px/1 system-ui;cursor:pointer}.gfoot button.pri{border-color:#2f7df6;background:#2f7df6;color:#fff;font-weight:600}' +
    ' .gfoot button:disabled{opacity:.4}' +
    '.gtoast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:#a9822f;color:#fff6e0;' +
    'padding:9px 14px;border-radius:10px;font:12.5px/1.4 system-ui;opacity:0;pointer-events:none;transition:opacity .18s;' +
    'max-width:82vw;text-align:center;z-index:5}.gtoast.on{opacity:1}';

  root.innerHTML = '<style>' + CSS + '</style>' +
    '<div class="gmask" id="gmask">' +
    '<div class="ghead"><b id="gtitle"></b><span class="tag" id="gtag">guide</span><span class="sp"></span>' +
    '<button id="gx" type="button"></button></div>' +
    '<div class="chips" id="gchips"></div>' +
    '<div class="gbody" id="gbody"></div>' +
    '<div class="gtoast" id="gtoast"></div>' +
    '<div class="gfoot"><button id="gprev" type="button"></button><span class="pg" id="gpg"></span>' +
    '<span class="sp"></span><button id="gnext" class="pri" type="button"></button></div>' +
    '</div>';

  function $(id) { return root.getElementById(id); }
  var mask = $('gmask'), body = $('gbody'), chips = $('gchips'), toastEl = $('gtoast');
  function flash(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.className = 'gtoast on';
    clearTimeout(flash._t);
    flash._t = setTimeout(function () { toastEl.className = 'gtoast'; }, 2400);
  }
  var idx = 0;

  function lang() {
    var l = '';
    try { if (window.MCT_LANG && window.MCT_LANG.resolved) l = window.MCT_LANG.resolved(); } catch (e) { }
    if (!l) l = (document.documentElement && document.documentElement.lang) || '';
    if (!l) { try { l = localStorage.getItem('mcbeLang') || localStorage.getItem('mctLang') || ''; } catch (e) { } }
    if (!l || l === 'auto') l = navigator.language || 'zh-CN';
    l = String(l).replace('-', '_');
    if (TXT[l]) return l;
    if (/^zh_(tw|hk|mo)/i.test(l) || /hant/i.test(l)) return 'zh_TW';
    if (/^zh/i.test(l)) return 'zh_CN';
    return 'en_US';
  }
  function T() { return TXT[lang()]; }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  function render() {
    var t = T(), id = ORDER[idx], ch = t.ch[id];
    $('gtitle').textContent = t.title;
    $('gx').textContent = t.close;
    $('gprev').textContent = t.prev;
    $('gprev').disabled = idx <= 0;
    $('gnext').textContent = idx >= ORDER.length - 1 ? t.finish : t.next;
    $('gpg').textContent = t.page.replace('%s', idx + 1).replace('%s', ORDER.length);

    chips.innerHTML = ORDER.map(function (k, i) {
      return '<button type="button" data-i="' + i + '"' + (i === idx ? ' class="on"' : '') + '>' +
        esc(t.ch[k].n) + '</button>';
    }).join('');

    var goCmd = GO[id];
    var html = '<div class="gcard">' +
      '<div class="gno">' + String(idx + 1).padStart(2, '0') + ' / ' + ORDER.length + '</div>' +
      '<h3>' + esc(ch.n) + '</h3>' +
      '<p class="glead">' + esc(ch.lead) + '</p>' +
      '<ol>' + ch.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      (ch.tip ? '<div class="gtip">' + esc(ch.tip) + '</div>' : '') +
      (goCmd ? '<div class="grow"><button class="gbtn go" type="button" id="ggo">' + esc(t.go) + ' →</button></div>' : '') +
      '</div>' +
      '<p style="color:#7f8ea4;font-size:11.5px;margin:10px 2px 0">' + esc(t.hint) + '</p>';
    body.innerHTML = html;
    body.scrollTop = 0;

    var go = $('ggo');
    if (go) {
      go.addEventListener('click', function () {
        if (NEED_PACK[id] && !hasPack()) { flash(t.needPack); return; }
        close();
        try {
          if (window.MCTConsole && window.MCTConsole.run) window.MCTConsole.run(goCmd);
        } catch (e) { /* 控制台还没就绪就不跳，别炸 */ }
      });
    }
    chips.querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () { idx = +b.getAttribute('data-i'); render(); });
    });
    try { localStorage.setItem('mct.guide.last', id); } catch (e) { }
  }

  function open(chapter) {
    document.body.appendChild(host);
    mask.classList.add('on');
    if (chapter) {
      var i = ORDER.indexOf(chapter);
      idx = i >= 0 ? i : idx;
    } else {
      var last = '';
      try { last = localStorage.getItem('mct.guide.last') || ''; } catch (e) { }
      var li = ORDER.indexOf(last);
      if (li >= 0) idx = li;
    }
    render();
  }
  function close() { mask.classList.remove('on'); }
  function next() { if (idx < ORDER.length - 1) { idx++; render(); } else close(); }
  function prev() { if (idx > 0) { idx--; render(); } }

  $('gx').addEventListener('click', close);
  $('gnext').addEventListener('click', next);
  $('gprev').addEventListener('click', prev);

  /* 键盘：Esc 关，左右翻页（电脑上顺手） */
  window.addEventListener('keydown', function (e) {
    if (!mask.classList.contains('on')) return;
    if (e.key === 'Escape') { close(); }
    else if (e.key === 'ArrowRight') { next(); }
    else if (e.key === 'ArrowLeft') { prev(); }
  }, true);

  /* 手机左右滑 */
  (function () {
    var x0 = 0, y0 = 0, t0 = 0;
    body.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now();
    }, { passive: true });
    body.addEventListener('touchend', function (e) {
      if (!e.changedTouches.length) return;
      var dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      if (Date.now() - t0 > 700) return;
      if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
      if (dx < 0) next(); else prev();
    }, { passive: true });
  })();

  try {
    window.addEventListener('mctlangchange', function () { if (mask.classList.contains('on')) render(); });
  } catch (e) { }

  window.MCTGuide = {
    __inited: true,
    version: '1.0.0',
    chapters: ORDER.slice(),
    open: open,
    close: close,
    next: next,
    prev: prev,
    total: function () { return ORDER.length; }
  };

  /* 顶栏按钮 + 右下角浮球：脚本可能在 header 之后才跑，所以等 DOM 好了再挂 */
  function bindBtn() {
    var b = document.getElementById('btnGuide');
    if (b && !b.__bound) {
      b.__bound = true;
      b.addEventListener('click', function () { open(); });
    }
    if (!document.getElementById('fabGuide')) {
      var stack = document.getElementById('mctFabStack');
      if (!stack) { stack = document.createElement('div'); stack.id = 'mctFabStack'; document.body.appendChild(stack); }
      var fab = document.createElement('button');
      fab.id = 'fabGuide';
      fab.className = 'ms-fab';   /* 跟控制台 / 服务器 / 脚本工坊 用同一套浮球样式，颜色和右边距才不会跳出来 */
      fab.type = 'button';
      fab.innerHTML = '<b>?</b>';
      fab.appendChild(document.createTextNode('指导'));
      fab.title = '使用指导：一页一件事，看完会用';
      fab.addEventListener('click', function () { open(); });
      stack.insertBefore(fab, stack.firstChild);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindBtn);
  else bindBtn();
})();
