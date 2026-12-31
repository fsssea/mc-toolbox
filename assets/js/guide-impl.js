/* MC工具箱 · 指导页的「它是怎么做到的」补充段 (MC Toolbox · the "how it actually works" notes for the guide)
 * 单独放一个文件，是为了不把 guide.js 那份纯文案再撑大；guide.js 读 window.MCTGuideImpl 渲染。
 * Kept separate so guide.js stays a copy file; guide.js renders whatever is in window.MCTGuideImpl.
 * 每章 2–3 句，说清代码里到底干了什么，别写成产品介绍。
 */
(function () {
  'use strict';
  window.MCTGuideImpl = {
    zh_CN: {
      title: '它是怎么做到的',
      ch: {
        start: [
          '五端其实是同一套网页：手机是系统浏览器外壳套着 assets 文件夹，电脑是桌面外壳套同一份，网页版直接在浏览器里跑。所以改一处，五个地方一起变。',
          '你的文件从来没被传到网上：点「选择文件」时，浏览器把包读进内存里的一张「文件名 → 内容」表，之后所有操作都在这张表上做。'
        ],
        ui: [
          '深色浅色不是换两套图：代码给页面根节点挂一个主题标记，颜色全靠一组变量，换标记整套颜色跟着变；你选的记在本机存储里，下次打开还在。',
          '语言同理，切换后发一个「语言变了」的通知，各个面板收到就重画自己的文字，不用刷新页面。',
          '「全屏」调的是浏览器自带的全屏接口，退出也调它，不涉及任何画面缩放代码。'
        ],
        rules: [
          '「原文件不动」是结构决定的：包被解开后只有内存里那份副本可写，你的磁盘文件从头到尾只被读过一次。',
          '导出才是唯一的写盘动作：那一刻才把内存表重新压成一个新压缩包。所以中途关掉、崩溃、断电，原件都还是原样。'
        ],
        load: [
          '识别靠后缀名加分诊：.mcpack、.mcaddon、.mcworld、.mctemplate、.mcstructure、.zip 全按压缩包拆，拆完再看里面有没有游戏认得的那几个清单文件，就能判断是包、地图还是结构。',
          '为什么只先展开一层：文件夹是点一下才生成一行，不点就不建。一个大包几千个文件，一次全铺出来手机会卡死，所以故意懒着来。'
        ],
        edit: [
          '编辑器改的是内存表里的那段文字，按下保存只是把改动确认在这张表上，一个字节都没往你的文件里写。',
          '新建文件、新建文件夹就是往这张表里插一条记录，所以它马上出现在树上，和真实磁盘一点关系都没有。',
          '「世界统计」是遍历这张表累加每个条目的大小算出来的，不是去问系统。'
        ],
        newpack: [
          '「制作器」本质是几个表单拼字符串：你填的名字、类型、内容被拼成游戏要求的清单文件加目录结构，再塞进同一张内存表。',
          '所以做完的包跟「放进来的包」走的是完全一样的后续流程——能改、能导出，代码里没有第二条路。',
          '「创作工坊」里那几样是独立小工具，贴图生成器把像素点画到一张画布上再转成图片文件写进包里。'
        ],
        export: [
          '导出就是把内存表重新压成 zip：遍历每个条目、按原路径写回去，最后按类型给个后缀（.mcpack / .mcworld 等）。',
          '网页版走浏览器的下载，安卓走应用的保存接口落到「下载」文件夹，桌面包直接写你选的位置——三条路，压缩那一步是同一段代码。',
          '所以导出的文件是软件重新生成的，不是你原来那个文件被改过。'
        ],
        l10n: [
          '汉化做的是文本替换：读出包里 texts 目录下的语言文件，按「键 = 值」一行行拆开，把值换成中文再写回同一路径。',
          '译名修正走的是三段查表：先拿到那串代号，查它在官方名单里对应的正式键名，再去官方语言文件里取当前语言的名字。',
          '名单是打开时才从官方仓库拉的，拉到就存在本机缓存里，所以游戏更新加了新方块，不用等软件发版也能认出来。'
        ],
        world: [
          '地图数据是存在一个数据库文件里的（游戏自己用的那种二进制格式），软件写了读取器，一条条解出「这块地的坐标 → 方块编号」。',
          '拿到方块编号后按高度取最上面那块，着上对应颜色，一格一格画到画布上，就是你看到的那张俯视图。',
          '「玩家数据」是解存档里那几个固定名字的数据块，把背包、经验、坐标读出来摆成表，全程只读不写。'
        ],
        tools: [
          '每个工具是一个独立的脚本或页面，点进去才加载，关掉就释放，所以工具再多也不拖慢主页。',
          '工具之间不共享内存，拿数据靠显式传（比如把整个存档的字节丢给区块编辑器），不会互相踩。',
          '需要画图的地方统一走同一个渲染层，安卓上还能切成系统原生渲染，避免网页渲染在低端机上糊成一片。'
        ],
        knowledge: [
          '内容是随包带的静态页面，打开只是盖一个面板、里面塞一个内嵌窗口指向那些页面，不联网、不查数据库。',
          '所以断网也能看，代价是内容跟着版本走，更新要等新版本把它们一起换掉。'
        ],
        market: [
          '打开时按顺序试四个地址拉同一份目录文件（镜像、主站、备用镜像、原始地址），谁先回就用谁，单个地址 8 秒没回就换下一个。',
          '上次成功的地址会记下来，下次先试它，省得每次都先撞一鼻子灰。',
          '打分只写在本机的存储里，不上传；目录里标了适用版本，代码会拿当前版本号去筛，不合适的直接不显示。'
        ],
        account: [
          'ID 是服务器数据库分配的，靠主键保证不会重复，客户端只负责显示，改不了。',
          '昵称的唯一性也是数据库唯一索引挡的，所以两个人不可能抢到同一个名字。',
          '本机只存三样：ID、恢复码、登录状态；注册完就不再联网，之后所有功能都读本地这份。'
        ],
        ext: [
          '.mctoolbox 其实就是个 zip：先读里面的清单文件，核对它声明的名字、版本、权限，再逐个校验文件有没有被改过。',
          '插件代码跑在一个网页里的 Lua 解释器沙箱中，那个沙箱把读写系统文件、加载外部库的口子全封了，只能用软件开给它的那几个接口。',
          '所以「乱要权限的包会被拒」是真的拒：清单里申请了不认识的权限，加载这一步就停住。'
        ],
        cmd: [
          '控制台维护一张表，每一行是「英文名 → 打开哪个界面 + 怎么判断它已经开着」。',
          '敲 /jump 加名字，就是在这张表里查一行，然后调那一行记着的打开动作；名字打错会直接告诉你没有这个。',
          '只敲一个 / 会把这整张表列出来做补全，所以能用的名字永远跟代码里实际注册的一致，不会出现「文档写了但点了没反应」。'
        ],
        server: [
          '导出的是服务端真正会读的那几个文件：一份服务器配置、一份权限名单、一份世界设置，再加一份人话说明。',
          '服务端其实只认「管理员 / 普通 / 访客」三档，没有「几级管理员」这种字段。所以等级另外存一个小文件跟着走，下次导入还能还原。',
          '权限名单只认玩家那串固定编号，光填名字服务端不理。所以只填了名字的人先放进白名单，等他第一次进服拿到编号再补上，说明里会点名提醒。'
        ],
        conv: [
          '转换程序没打进安装包：第一次点进来时，按手机是 32 位还是 64 位下载对应那一套（Java 运行时 + 转换程序）。',
          '下完先核对文件指纹（一串算出来的校验值），对得上才解压，然后在本机记一个「已就绪」，以后断网也能用。',
          '点「删除」就是把那个文件夹整个删掉，那 100 MB 立刻回来，别处没有任何依赖它。'
        ],
        help: [
          '每条错误都有固定编号（E01 到 E19），弹窗按四段拼出来：结论、为什么、怎么办、关掉会怎样，文案都写在代码里，不临时编。',
          '「复制诊断信息」是把版本号、系统、屏幕大小、刚才那步操作打包成一段文字，方便你直接粘给作者。',
          '「先不管」只是把这条遮罩关掉，错误处理流程到此为止，不会顺手把程序退出。'
        ]
      }
    },
    zh_TW: {
      title: '它是怎麼做到的',
      ch: {
        start: [
          '五端其實是同一套網頁：手機是系統瀏覽器外殼套著 assets 資料夾，電腦是桌面外殼套同一份，網頁版直接在瀏覽器裡跑。所以改一處，五個地方一起變。',
          '你的檔案從來沒被傳到網路上：點「選擇檔案」時，瀏覽器把包讀進記憶體裡的一張「檔名 → 內容」表，之後所有操作都在這張表上做。'
        ],
        ui: [
          '深色淺色不是換兩套圖：程式給頁面根節點掛一個主題標記，顏色全靠一組變數，換標記整套顏色跟著變；你選的記在本機儲存裡，下次打開還在。',
          '語言同理，切換後發一個「語言變了」的通知，各面板收到就重畫自己的文字，不用重新整理頁面。',
          '「全螢幕」調的是瀏覽器自帶的全螢幕介面，退出也調它，不涉及任何畫面縮放程式。'
        ],
        rules: [
          '「原檔不動」是結構決定的：包被解開後只有記憶體裡那份副本可寫，你的磁碟檔案從頭到尾只被讀過一次。',
          '匯出才是唯一的寫入動作：那一刻才把記憶體表重新壓成一個新壓縮包。所以中途關掉、崩潰、斷電，原檔都還是原樣。'
        ],
        load: [
          '辨識靠副檔名加分診：.mcpack、.mcaddon、.mcworld、.mctemplate、.mcstructure、.zip 全按壓縮包拆，拆完再看裡面有沒有遊戲認得的那幾個清單檔，就能判斷是包、地圖還是結構。',
          '為什麼只先展開一層：資料夾是點一下才生成一行，不點就不建。一個大包幾千個檔案，一次全鋪出來手機會卡死，所以故意懶著來。'
        ],
        edit: [
          '編輯器改的是記憶體表裡的那段文字，按下儲存只是把改動確認在這張表上，一個位元組都沒往你的檔案裡寫。',
          '新建檔案、新建資料夾就是往這張表裡插一條記錄，所以它馬上出現在樹上，和真實磁碟一點關係都沒有。',
          '「世界統計」是走一遍這張表累加每個項目的大小算出來的，不是去問系統。'
        ],
        newpack: [
          '「製作器」本質是幾個表單拼字串：你填的名字、類型、內容被拼成遊戲要求的清單檔加目錄結構，再塞進同一張記憶體表。',
          '所以做完的包跟「放進來的包」走的是完全一樣的後續流程——能改、能匯出，程式裡沒有第二條路。',
          '「創作工坊」裡那幾樣是獨立小工具，貼圖產生器把像素點畫到一張畫布上再轉成圖片檔寫進包裡。'
        ],
        export: [
          '匯出就是把記憶體表重新壓成 zip：走過每個項目、按原路徑寫回去，最後按類型給個副檔名（.mcpack / .mcworld 等）。',
          '網頁版走瀏覽器的下載，安卓走應用程式的儲存介面落到「下載」資料夾，桌面包直接寫你選的位置——三條路，壓縮那一步是同一段程式。',
          '所以匯出的檔案是軟體重新產生的，不是你原來那個檔案被改過。'
        ],
        l10n: [
          '在地化做的是文字替換：讀出包裡 texts 目錄下的語言檔，按「鍵 = 值」一行行拆開，把值換成中文再寫回同一路徑。',
          '譯名修正走的是三段查表：先拿到那串代號，查它在官方名單裡對應的正式鍵名，再去官方語言檔裡取目前語言的名字。',
          '名單是打開時才從官方倉庫拉的，拉到就存在本機快取裡，所以遊戲更新加了新方塊，不用等軟體發版也能認出來。'
        ],
        world: [
          '地圖資料是存在一個資料庫檔案裡的（遊戲自己用的那種二進位格式），軟體寫了讀取器，一條條解出「這塊地的座標 → 方塊編號」。',
          '拿到方塊編號後按高度取最上面那塊，著上對應顏色，一格一格畫到畫布上，就是你看到的那張俯視圖。',
          '「玩家資料」是解存檔裡那幾個固定名字的資料塊，把背包、經驗、座標讀出來擺成表，全程只讀不寫。'
        ],
        tools: [
          '每個工具是一個獨立的腳本或頁面，點進去才載入，關掉就釋放，所以工具再多也不拖慢主頁。',
          '工具之間不共享記憶體，拿資料靠明確傳（比如把整個存檔的位元組丟給區塊編輯器），不會互相踩。',
          '需要畫圖的地方統一走同一個渲染層，安卓上還能切成系統原生渲染，避免網頁渲染在低階機上糊成一片。'
        ],
        knowledge: [
          '內容是隨包帶的靜態頁面，打開只是蓋一個面板、裡面塞一個內嵌視窗指向那些頁面，不連網、不查資料庫。',
          '所以斷網也能看，代價是內容跟著版本走，更新要等新版本把它們一起換掉。'
        ],
        market: [
          '打開時按順序試四個位址拉同一份目錄檔（鏡像、主站、備用鏡像、原始位址），誰先回就用誰，單個位址 8 秒沒回就換下一個。',
          '上次成功的位址會記下來，下次先試它，省得每次都先撞一鼻子灰。',
          '打分只寫在本機的儲存裡，不上傳；目錄裡標了適用版本，程式會拿目前版本號去篩，不合適的直接不顯示。'
        ],
        account: [
          'ID 是伺服器資料庫分配的，靠主鍵保證不會重複，客戶端只負責顯示，改不了。',
          '暱稱的唯一性也是資料庫唯一索引擋的，所以兩個人不可能搶到同一個名字。',
          '本機只存三樣：ID、恢復碼、登入狀態；註冊完就不再連網，之後所有功能都讀本機這份。'
        ],
        ext: [
          '.mctoolbox 其實就是個 zip：先讀裡面的清單檔，核對它宣告的名字、版本、權限，再逐個校驗檔案有沒有被改過。',
          '外掛程式碼跑在一個網頁裡的 Lua 解譯器沙箱中，那個沙箱把讀寫系統檔案、載入外部函式庫的口子全封了，只能用軟體開給它的那幾個介面。',
          '所以「亂要權限的包會被拒」是真的拒：清單裡申請了不認識的權限，載入這一步就停住。'
        ],
        cmd: [
          '控制台維護一張表，每一列是「英文名 → 打開哪個介面 + 怎麼判斷它已經開著」。',
          '敲 /jump 加名字，就是在這張表裡查一列，然後調那一列記著的打開動作；名字打錯會直接告訴你沒有這個。',
          '只敲一個 / 會把這整張表列出來做補全，所以能用的名字永遠跟程式裡實際註冊的一致，不會出現「文件寫了但點了沒反應」。'
        ],
        server: [
          '匯出的是伺服器真正會讀的那幾個檔案：一份伺服器設定、一份權限名單、一份世界設定，再加一份人話說明。',
          '伺服器其實只認「管理員 / 普通 / 訪客」三檔，沒有「幾級管理員」這種欄位。所以等級另外存一個小檔案跟著走，下次匯入還能還原。',
          '權限名單只認玩家那串固定編號，光填名字伺服器不理。所以只填了名字的人先放進白名單，等他第一次進服拿到編號再補上，說明裡會點名提醒。'
        ],
        conv: [
          '轉換程式沒打進安裝包：第一次點進來時，按手機是 32 位還是 64 位下載對應那一套（Java 執行環境 + 轉換程式）。',
          '下完先核對檔案指紋（一串算出來的校驗值），對得上才解壓，然後在本機記一個「已就緒」，以後斷網也能用。',
          '點「刪除」就是把那個資料夾整個刪掉，那 100 MB 立刻回來，別處沒有任何東西依賴它。'
        ],
        help: [
          '每條錯誤都有固定編號（E01 到 E19），彈窗按四段拼出來：結論、為什麼、怎麼辦、關掉會怎樣，文案都寫在程式裡，不臨時編。',
          '「複製診斷資訊」是把版本號、系統、螢幕大小、剛才那步操作打包成一段文字，方便你直接貼給作者。',
          '「先不管」只是把這條遮罩關掉，錯誤處理流程到此為止，不會順手把程式退出。'
        ]
      }
    },
    en_US: {
      title: 'How it actually works',
      ch: {
        start: [
          'All five builds are the same web app: on Android a system browser shell wraps the assets folder, on desktop a shell wraps the same folder, and the web build just runs in a browser. Change one place and all five change.',
          'Your files never get uploaded. Choosing a file reads the archive into an in-memory table of "path -> bytes", and every later operation works on that table.'
        ],
        ui: [
          'Themes are not two sets of images: the code tags the root element with a theme name and all colours come from variables, so swapping the tag repaints everything. Your choice is stored locally and restored next launch.',
          'Language works the same way: switching fires a "language changed" event, each panel redraws its own copy, and the page never reloads.',
          'Full screen just calls the browser full-screen API and calls it again to leave. No scaling code is involved.'
        ],
        rules: [
          '"The original never changes" is structural: once unpacked, only the in-memory copy is writable, and your file on disk is read exactly once.',
          'Export is the only write: that is the moment the table is compressed into a brand-new archive. Close the app, crash, lose power mid-way and the original is still intact.'
        ],
        load: [
          'Detection is extension plus inspection: .mcpack, .mcaddon, .mcworld, .mctemplate, .mcstructure and .zip are all unpacked as archives, then the manifest files inside decide whether it is a pack, a world or a structure.',
          'Only one level is expanded at first because folders create their rows on demand. A big pack can hold thousands of files, and building them all at once freezes a phone.'
        ],
        edit: [
          'The editor rewrites a string inside the in-memory table. Pressing save only confirms that edit in the table; not one byte reaches your file.',
          'New file and new folder simply insert rows into that table, which is why they appear instantly and have nothing to do with the real disk yet.',
          'World statistics walks the table and sums entry sizes; it never asks the filesystem.'
        ],
        newpack: [
          'The maker is form fields turned into text: your name, type and content are assembled into the manifest and folder layout the game expects, then inserted into the same in-memory table.',
          'So a pack you make follows exactly the same path as a pack you opened: editable, exportable, no second code path.',
          'The studio tools are separate utilities; the texture generator paints pixels onto a canvas and writes the result into the pack as an image file.'
        ],
        export: [
          'Export recompresses the table into a zip: walk every entry, write it back at its original path, then pick the extension by type (.mcpack, .mcworld and so on).',
          'The browser downloads it, Android saves it through the app storage API into Downloads, the desktop build writes to the folder you pick. Three routes, one compression routine.',
          'Which means the exported file is newly generated, not your original file mutated.'
        ],
        l10n: [
          'Localisation is text replacement: read the language files under texts, split them into key = value lines, replace the values and write them back to the same path.',
          'Name correction is a three-step lookup: take the raw code, find its official key in the ID list, then read the display name for the current language from the official language file.',
          'That list is fetched from the official repository when the dialog opens and then cached locally, so new blocks from a game update are recognised without waiting for an app release.'
        ],
        world: [
          'Map data lives in a database file (the game\'s own binary format). The app ships a reader that decodes records into "chunk coordinates -> block id".',
          'For each column it takes the topmost block, maps the id to a colour and paints one cell on a canvas, which is the top-down map you see.',
          'Player data decodes a few fixed-name records in the save: inventory, experience, position, shown as a table. Read-only throughout.'
        ],
        tools: [
          'Every tool is its own script or page, loaded on open and released on close, so a long list of tools never slows the home screen.',
          'Tools do not share memory; data is passed explicitly (the whole save\'s bytes go to the chunk editor), so they cannot corrupt each other.',
          'Anything that draws goes through one render layer, which on Android can switch to the system renderer so low-end phones do not end up with a blurry mess.'
        ],
        knowledge: [
          'The content is static pages shipped with the app. Opening it just places a panel with an embedded view pointing at those pages: no network, no database.',
          'That is why it works offline, at the cost of content only changing when a new build replaces it.'
        ],
        market: [
          'Opening it tries four mirrors in order for the same catalogue file, using whichever answers first; each gets 8 seconds before the next is tried.',
          'The last source that worked is remembered and tried first, so every launch does not start by hitting a dead mirror.',
          'Ratings stay in local storage and are never uploaded; entries declare which app versions they support and the code filters by the current version.'
        ],
        account: [
          'The ID is assigned by the server database, where the primary key prevents duplicates. The client can display it but cannot change it.',
          'Nickname uniqueness is enforced by a database unique index, so two people cannot end up with the same name.',
          'The device stores only three things: ID, recovery code, signed-in state. After registration nothing touches the network for normal use.'
        ],
        ext: [
          '.mctoolbox is really a zip: the runtime reads the manifest inside, checks the declared name, version and permissions, then verifies each file against the checksums.',
          'Extension code runs in a Lua interpreter sandbox inside the page. That sandbox removes file access and module loading, leaving only the handful of APIs the app exposes.',
          'So refusing a greedy pack is a real refusal: asking for a permission the runtime does not know stops the load right there.'
        ],
        cmd: [
          'The console holds a table where each row is "English id -> which screen to open + how to tell it is already open".',
          'Typing /jump plus a name looks up one row and calls the opener recorded there; a wrong name reports that it does not exist.',
          'Typing a bare slash lists the whole table for completion, so the names always match what the code actually registered - no dead entries.'
        ],
        server: [
          'The export contains the files the dedicated server really reads: a server config, a permission list, world settings, plus a plain-language readme.',
          'The server only knows operator / member / visitor. There is no "OP level" field, so levels ride along in a small side file that a re-import restores.',
          'The permission list only accepts player XUIDs and ignores bare names. Anyone who only has a name goes on the allow list first and is named in the readme so you can fill the ID in after their first join.'
        ],
        conv: [
          'The converter is not bundled: the first time you open it, it downloads the matching set for a 32-bit or 64-bit device (a Java runtime plus the converter itself).',
          'The download is verified against a checksum, unpacked only if it matches, then marked ready locally so it keeps working offline.',
          'Delete removes that folder entirely, returns the ~100 MB immediately, and nothing else depends on it.'
        ],
        help: [
          'Every error has a fixed code (E01 to E19). The dialog is assembled from four parts - conclusion, cause, what to do, what happens if you close it - all written in the code, never improvised.',
          'Copy diagnostics packs the version, platform, screen size and the step you just took into one block of text you can paste to the author.',
          'Dismiss simply closes that overlay. The error path ends there and never quits the app for you.'
        ]
      }
    }
  };
})();
