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

  var ORDER = ['start', 'ui', 'rules', 'load', 'edit', 'newpack', 'export', 'l10n', 'world', 'tools', 'knowledge', 'market', 'account', 'ext', 'cmd', 'server', 'conv', 'help'];

  /* 「带我去」：用控制台的 /jump 打开对应界面，不重复实现一套跳转 */
  var GO = {
    load: '/jump home',
    edit: '/jump home',
    newpack: '/jump home',
    export: '/jump home',
    l10n: '/jump localize',
    world: '/jump map',
    tools: '/jump hub',
    knowledge: '/jump knowledge',
    market: '/jump market',
    account: '/jump account',
    ext: '/jump ext',
    cmd: '/jump console',
    server: '/jump server',
    conv: '/jump converter',
    help: '/jump errhelp'
  };

  /* 这些界面没包就没东西看，先提示选包 (these screens are empty until a pack is loaded) */
  var NEED_PACK = { world: 1, l10n: 1 };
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
          lead: '这就是个「什么都干一点」的小工具箱：拆开别人的包看里面是啥、改一改、看看自己的地图长什么样、查查游戏里的东西，还能自己开个服务器。',
          steps: [
            '手上的压缩包、附加包、地图存档，都能丢进来，它自己会认出这是什么东西。',
            '全程不用联网，没信号、坐飞机都能干活。只有「存档互转」第一次要下去一个转换工具。',
            '手机、电脑、网页打开是同一套界面，会一个就会三个。',
            '一般左边是文件夹（点进去往里走），右边是内容（点开就能看、能改）。',
            '找不到东西就按这个「指导」，一页只说一件事，看完基本都会用。'
          ],
          tip: '不想读字也行：每页下面有个「带我去」，点一下就跳到那个界面，边点边看学得最快。'
        },
        ui: {
          n: '把界面调顺手',
          lead: '右上角那几样是调顺手用的，跟干活没关系，随便点，点坏了也不影响你的文件。',
          steps: [
            '最左边那个下拉是颜色：深色、浅色、跟随系统。晚上用深色不刺眼。',
            '右边那个下拉是语言：软件界面和说明用哪国话，选了就一直用它。',
            '「音效开」点一下会变成「音效关」，关的只是按钮的咔哒声，功能一点不影响。',
            '「全屏」把界面铺满整个屏幕，投屏、电脑上看更舒服；再点一次就退回来。',
            '「指导」这个按钮一直在，不用怕这次看完下次找不到了。'
          ]
        },
        rules: {
          n: '先记住三条规矩',
          lead: '这三条记住了，能省掉一大半麻烦。',
          steps: [
            '原始文件不会被改：你在软件里改来改去，改的都是「软件里的那一份」，只有点了「导出」才会生出一个新文件。',
            '改之前先导出一份放着。改坏了还有原件，这是唯一不会后悔的操作。',
            '有些界面在放包之前是空的，不是坏了，先把一个包放进去再看。',
            '手机空间不够的时候，软件会直接告诉你，不会悄悄失败让你以为成了。'
          ],
          tip: '报错了先别慌：屏幕上那段提示会写清出了什么事、下一步该干嘛，照着做基本都能过。'
        },
        load: {
          n: '第一步：把文件放进来',
          lead: '所有活都是围着一个文件干的，所以第一步永远是先把文件放进来。',
          steps: [
            '点「选择文件」，从手机或电脑里挑一个。挑不到就点「应用存储」，那里是软件自己的文件夹，从别处下载来的东西常常在里面。',
            '能认的东西有：附加包（.mcpack）、一次装好几个包的合集（.mcaddon）、地图存档（.mcworld、.mctemplate）、建筑结构（.mcstructure），普通压缩包（.zip）也认。',
            '放进来以后，左边会出现一层层文件夹：点文件夹往里进，点文件看内容。一开始只展开一层是故意的，大包一次全展开会卡半天。',
            '放错了、想换一个，再点一次「选择文件」就行，不会把上一个弄坏。'
          ],
          tip: '看不出来这是什么包？放进去点开里面的文件，看文件名基本就猜到了。'
        },
        edit: {
          n: '看看包里有什么，顺手改一改',
          lead: '包放进来以后，右边就是编辑器，看到什么就能改什么。',
          steps: [
            '顶部那一排按钮：重命名（改名字）、删除、新建文件、新建文件夹、导出 / 另存。',
            '点开一个文件，里面是文字就能直接改。按 Ctrl+S 只是「先存在软件里」，还不算真的存到手机里。',
            '想加东西就点「新建文件」，把名字和内容填进去，它会出现在左边对应的位置。',
            '改错了想反悔：只要还没点「导出」，关掉重进就是原样。',
            '「世界统计」能告诉你这个包大概多大、里面有多少东西，动手前心里有个数。'
          ],
          tip: '一次别改太多处。改一处、看一眼、导一次，真出问题也好找是哪一步弄坏的。'
        },
        newpack: {
          n: '手上没包？自己做一个',
          lead: '主页下面有「制作器」和「创作工坊」两个入口，都是给从零开始的人准备的。',
          steps: [
            '「制作器」是带着你一步步做：起名字、选类型、填内容，最后给你一个能直接用的包。',
            '「创作工坊」里是几样现成的小工具：新建附加包（从空白开始）、贴图生成器（画方块、物品、生物的脸）、语法模板库（各种现成代码片段，抄来改）。',
            '做出来的包会直接出现在主页，跟放进来的一样，能接着改、接着导出。',
            '卡住了回来看这一页，或者去「知识讲解」查查那个名词到底什么意思。'
          ],
          tip: '第一次做，先做一个最小的包（只有名字加一张图），把流程跑通，再往里加东西。'
        },
        export: {
          n: '改完怎么拿到手、怎么装回游戏',
          lead: '改是一回事，能不能用是另一回事，最后都要走「导出」这一步。',
          steps: [
            '点「导出 / 另存」，软件会生出一个新文件，原来那个一点没动。',
            '手机导出的文件一般在「下载」文件夹里；电脑就在你选的位置。',
            '想装回游戏：在文件管理器里点这个文件，选「用 Minecraft 打开」，游戏会自己把它装进去。',
            '地图类的文件装好后，会出现在游戏「世界」列表里，进去就是改过的版本。',
            '导出完自己试一次：能进游戏、能看见改动，才算真的成了。'
          ],
          tip: '同一个包导很多次会得到一堆文件，名字后面带上日期，不然过两天分不清哪个最新。'
        },
        l10n: {
          n: '把别人的包变成中文',
          lead: '别人做的包经常是英文的。这两个按钮能把它变成中文，或者把看着像天书的代号换回游戏里正式的名字。',
          steps: [
            '「附加包汉化」：把包里英文的说明文字，照着翻一份中文写进去。翻完在中文游戏里就显示中文了。',
            '「译名修正」：包里的方块、物品经常写着一串英文代号，看着像乱码。它会把代号换成游戏里正式的中文名。',
            '新版本游戏加的新方块也不用等软件更新：名字是当场从官方名单里查的，新东西也认。',
            '翻完还是英文？多半是游戏语言没切到中文，或者这个包压根没写英文以外的文字。'
          ],
          tip: '翻译是一条条词条对着来的，专有名词可能翻得生硬，重要的包建议自己再顺一遍。'
        },
        world: {
          n: '看看自己的世界',
          lead: '这三个都是「只看不改」的，随便点，点不坏。',
          steps: [
            '「世界观看」：把地图画成一张从上往下看的图，能拖着看、对着坐标找地方，想知道家在哪一片特别方便。',
            '「玩家数据」：看这个存档里玩家的背包、经验、位置，摆成一张表，一眼看明白。',
            '「世界统计」：数一数有多少方块、多少生物，判断这是个小房子还是个大工程。',
            '这三个都要先放一个地图存档进来，没放的时候是空的。'
          ],
          tip: '看完想动手改，先导出一份备份再改。地图这种东西改坏了基本救不回来。'
        },
        tools: {
          n: '工具中心：二十多个小工具',
          lead: '「工具中心」里是一堆小工具，每个只干一件小事，用完就关，不占地方。',
          steps: [
            '比如：种子查询器（给一串数字，画出这张地图大概长什么样）、贴图生成器（画方块和物品的图案）、皮肤制作器（做人物的样子）、完整 NBT（钻到存档里看很细的数据）、结构编辑（单独改一个建筑）。',
            '每个工具点进去都有说明，看不懂就试着点两下，反正不改你的原文件。',
            '全部在本地跑，不联网，也不会把你的文件传到别的地方去。'
          ],
          tip: '工具太多不用记，用的时候现找。找不到就回主页点「工具中心」，列表里每个都有一句话说明。'
        },
        knowledge: {
          n: '知识讲解：不懂就查',
          lead: '「知识讲解」是查资料的地方，不用背，用到再查。',
          steps: [
            '里面分了：指令、食物、武器装备、方块、生物、附魔几类，点进去就是一条条讲解。',
            '写包的时候不确定某个东西叫啥、能干嘛，来这看一眼比瞎试快得多。',
            '这些讲解是随软件带的，不联网也能看。'
          ],
          tip: '想找某个词，直接用页面的查找功能搜（电脑上 Ctrl+F），比一层层翻快。'
        },
        market: {
          n: '市场：下别人做好的东西',
          lead: '「市场」是要联网的：这里能下载别人做好的包，全部免费。',
          steps: [
            '打开会先联网拉一份清单。没网会直接告诉你没网，不会一直转圈圈。',
            '每条都能看封面、截图、说明；觉得合适就点下载，下完直接能用。',
            '可以打分，你打的分只存在你这台设备上，别人看不到。',
            '清单会标「支持哪个版本」（这个包是给哪个版本的游戏做的），你的游戏太旧或太新，不合适的会不显示，免得下回来打不开。'
          ],
          tip: '下载下来的也是文件，想改就照前面的办法放进主页改，改完再导出。'
        },
        account: {
          n: '账号：可注册可不注册',
          lead: '「账号」是可选的。不注册照样用全部功能；注册只是为了在手机、电脑、网页之间认出是同一个人。',
          steps: [
            '注册不要手机号，也不要邮箱，点两下就好。',
            '注册时服务器会给你一串 ID，那就是你的账号；接着还要起一个昵称，昵称在所有人里不能重名。',
            '生成 ID 那一步必须联网，弄完以后就能离线用了。',
            '换手机、重装软件：点「我已有 ID」，把 ID 和一串「恢复码」填进去，账号就接回来了。',
            '恢复码一定要抄下来存好，丢了账号基本找不回来。'
          ],
          tip: '不想注册就点关闭，什么功能都不受影响。'
        },
        ext: {
          n: '扩展：别人写的新功能',
          lead: '「扩展」是给软件加功能的口子：别人写好的小插件，装进来就能多几个按钮。',
          steps: [
            '插件是一个 .mctoolbox 文件（其实就是个压缩包改了个后缀）。点「扩展」进去选文件就能装。',
            '装之前软件会先检查：这个包是不是完整的、有没有乱要权限。不合格会直接拒绝，不会硬装。',
            '装好以后新功能会出现在界面上；不想要了点卸载，删干净。',
            '插件是别人写的，装之前最好知道它从哪来。'
          ],
          tip: '官方自带的那些扩展可以先拿来试，熟悉了再看别人的。'
        },
        cmd: {
          n: '控制台：一句话跳过去',
          lead: '界面一层层点太慢的时候，在控制台敲一句话就能直接到。',
          steps: [
            '敲 /jump 加一个英文名字，比如 /jump map 就是直接打开「世界观看」。',
            '记不住名字就只敲一个 /，屏幕会列出所有能去的地方，边打边筛。',
            '敲 /help 能看到全部名字，以及它们对应哪个界面。',
            '名字只认英文，中文它认不出来。',
            '控制台在右下角那颗「控制台」，点开就能敲。'
          ],
          tip: '常用的记几个就够：map（地图）、hub（工具中心）、server（服务器）、errhelp（出问题怎么办）。'
        },
        server: {
          n: '开服务器',
          lead: '「服务器」能做三件事：建一份服务器档案、管谁能干什么、给服务器装包。做完导出一个包，丢到服务器电脑上就能开。',
          steps: [
            '新建要填三样：服务器叫什么、用哪个端口（一串数字，别人靠它找到你）、最低能进哪个版本的游戏。',
            '最低版本必须填，而且只能往上调，不能往回调。填低了，版本旧的玩家一进来就闪退或者看见一片空白。',
            '名字会查重：连得上官方名单时，会和别人的服务器比一比，撞名直接让你换一个，免得玩家连到名字对不上的地方。没网也能建，只是这一次不查。',
            '建好点导出，会得到一个压缩包：照里面那份说明，解压到服务器的文件夹里，再在游戏的「服务器」列表填地址，就能进。',
            '权限分三档：管理员（什么都能干）、普通玩家（正常玩）、访客（只能看看）。谁是哪档，随时改。',
            '还能直接改游戏里的世界设置（比如死掉掉不掉东西），不用进游戏一点点点。',
            '装附加包只收 .mcpack。同一个包（看它身上那串编号）如果版本更高，会自动把旧的删掉换成新的；想拿旧版本盖新版本，软件不让，防止把服务器弄坏。',
            '一个 .mcaddon 里常常装着好几个包，导入时会把里面的一起按规矩装好。',
            '不想让玩家自己装东西，可以打开「强制安装」：玩家一进来，服务器上的包自动装到他那儿。',
            '删除是从玩家那边真删掉，不是藏起来。'
          ],
          tip: '建完别只看界面显示成功，去游戏里真连一次：能进去、能看见你装的包，才算成。'
        },
        conv: {
          n: '存档互转',
          lead: '把「手机版」（基岩版）的地图和「电脑版」（Java 版）的地图互相换。地形、方块能带过去；箱子里的东西和玩家背包不搬。',
          steps: [
            '第一次用要先下一个转换工具：32 位的手机大概 72 MB，64 位大概 60 MB，解开占接近 100 MB。不点就不下，不占你的空间。',
            '下一次长期有效，之后断网也能转。空间不够就点「删除」，那 100 MB 立刻还给你，别的功能一点不受影响。',
            '选一个存档、选要转成哪个版本，点开始，下面会一行行显示进度；转完点保存，文件就到「下载」文件夹。',
            '能转的版本从老的到新的都有，列表里挑一个跟你游戏对得上的。'
          ],
          tip: '转之前把原存档复制一份。太大的存档（超过 60 MB）会提示转不了，先拆小再试。'
        },
        help: {
          n: '出问题了怎么办',
          lead: '这个软件报错不说代码，只说人话：出了什么事、为什么、现在怎么办、关掉会怎样。',
          steps: [
            '弹出来的提示有四段，从上往下读，第一段就是结论。',
            '「重试」是不关软件再试一次；「复制诊断信息」是把现场情况复制下来，发给作者最管用。',
            '「先不管」就是关掉这条提示，软件不会退出，别的功能照常用。',
            '想查某个错误码是什么意思，打开「故障提示一览」，从 E01 到 E19 都在里面。',
            '真卡死了：关掉软件重开；还不行，就把诊断信息发给作者。'
          ],
          tip: '报错的时候最好记一下你刚才点了什么，这是最快的线索。'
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
          lead: '這是個「什麼都幹一點」的小工具箱：拆開別人的包看裡面是什麼、改一改、看看自己的地圖長什麼樣、查查遊戲裡的東西，還能自己開個伺服器。',
          steps: [
            '手上的壓縮檔、附加包、地圖存檔，都能丟進來，它自己會認出這是什麼東西。',
            '全程不用連網，沒訊號、坐飛機都能幹活。只有「存檔互轉」第一次要下一個轉換工具。',
            '手機、電腦、瀏覽器打開是同一套介面，會一個就會三個。',
            '一般左邊是資料夾（點進去往裡走），右邊是內容（點開就能看、能改）。',
            '找不到東西就照這個「指導」，一頁只說一件事，看完基本都會用。'
          ],
          tip: '不想讀字也行：每頁下面有個「帶我去」，點一下就跳到那個介面。'
        },
        ui: {
          n: '把介面調順手',
          lead: '右上角那幾樣是調順手用的，跟幹活沒關係，隨便點，點壞了也不影響你的檔案。',
          steps: [
            '最左邊那個下拉是顏色：深色、淺色、跟隨系統。晚上用深色不刺眼。',
            '右邊那個下拉是語言：介面和說明用哪國話，選了就固定用它。',
            '「音效開」點一下會變成「音效關」，關的只是按鈕的咔噠聲。',
            '「全屏」把介面鋪滿整個螢幕，投屏、電腦上看更舒服；再點一次就退回來。',
            '「指導」這個按鈕一直在，不用怕這次看完下次找不到。'
          ]
        },
        rules: {
          n: '先記住三條規矩',
          lead: '這三條記住了，能省掉一大半麻煩。',
          steps: [
            '原始檔案不會被改：你在軟體裡改來改去，改的都是軟體裡那一份，只有點了「匯出」才會生出新檔案。',
            '改之前先匯出一份放著。改壞了還有原件，這是唯一不會後悔的操作。',
            '有些介面在放包之前是空的，不是壞了，先把一個包放進去。',
            '手機空間不夠時軟體會直接告訴你，不會悄悄失敗。'
          ],
          tip: '報錯了先別慌：螢幕上那段提示會寫清出了什麼事、下一步該幹嘛。'
        },
        load: {
          n: '第一步：把檔案放進來',
          lead: '所有活都是圍著一個檔案幹的，所以第一步永遠是先把檔案放進來。',
          steps: [
            '點「選擇檔案」，從手機或電腦挑一個。挑不到就點「應用儲存」，那裡是軟體自己的資料夾。',
            '能認的：附加包（.mcpack）、一次裝好幾個包的合集（.mcaddon）、地圖存檔（.mcworld、.mctemplate）、建築結構（.mcstructure），普通壓縮檔（.zip）也認。',
            '放進來後左邊會出現一層層資料夾：點資料夾往裡進，點檔案看內容。一開始只展開一層是故意的，大包一次全開會卡。',
            '放錯了、想換一個，再點一次「選擇檔案」就行。'
          ],
          tip: '看不出來是什麼包？放進去點開裡面的檔案，看檔名基本就猜到了。'
        },
        edit: {
          n: '看看包裡有什麼，順手改一改',
          lead: '包放進來以後，右邊就是編輯器，看到什麼就能改什麼。',
          steps: [
            '頂部那排按鈕：重新命名、刪除、新建檔案、新建資料夾、匯出 / 另存。',
            '點開一個檔案，裡面是文字就能直接改。按 Ctrl+S 只是先存在軟體裡，還不算真的存到手機。',
            '想加東西就點「新建檔案」，填名字和內容，它會出現在左邊對應的位置。',
            '改錯了想反悔：只要還沒點「匯出」，關掉重進就是原樣。',
            '「世界統計」能告訴你這個包大概多大、裡面有多少東西。'
          ],
          tip: '一次別改太多處。改一處、看一眼、匯一次。'
        },
        newpack: {
          n: '手上沒包？自己做一個',
          lead: '主頁下面有「製作器」和「創作工坊」兩個入口，都是給從零開始的人準備的。',
          steps: [
            '「製作器」是帶著你一步步做：起名字、選類型、填內容，最後給你一個能直接用的包。',
            '「創作工坊」裡是幾樣現成工具：新建附加包（從空白開始）、貼圖生成器（畫方塊、物品、生物的樣子）、語法模板庫（現成程式片段，抄來改）。',
            '做出來的包會直接出現在主頁，跟放進來的一樣，能接著改、接著匯出。',
            '卡住了回來看這一頁，或去「知識講解」查查那個名詞是什麼意思。'
          ],
          tip: '第一次做，先做一個最小的包（只有名字加一張圖），流程跑通再加東西。'
        },
        export: {
          n: '改完怎麼拿到手、怎麼裝回遊戲',
          lead: '改是一回事，能不能用是另一回事，最後都要走「匯出」這一步。',
          steps: [
            '點「匯出 / 另存」，軟體會生出一個新檔案，原來那個一點沒動。',
            '手機匯出的檔案一般在「下載」資料夾；電腦就在你選的位置。',
            '想裝回遊戲：在檔案管理員裡點這個檔案，選「用 Minecraft 開啟」，遊戲會自己裝進去。',
            '地圖類的檔案裝好後，會出現在遊戲「世界」清單裡，進去就是改過的版本。',
            '匯出完自己試一次：能進遊戲、能看見改動，才算真的成了。'
          ],
          tip: '同一個包匯很多次會得到一堆檔案，名字後面帶上日期，不然分不清哪個最新。'
        },
        l10n: {
          n: '把別人的包變成中文',
          lead: '別人做的包常常是英文的。這兩個按鈕能把它變成中文，或把看著像亂碼的代号換回正式名字。',
          steps: [
            '「附加包漢化」：把包裡英文的說明文字，照著翻一份中文寫進去。',
            '「譯名修正」：包裡的方塊、物品常寫著一串英文代号，它會換成遊戲裡正式的中文名。',
            '新版本遊戲加的新方塊也不用等軟體更新：名字是當場從官方名單裡查的。',
            '翻完還是英文？多半是遊戲語言沒切到中文，或這個包壓根沒寫英文以外的文字。'
          ],
          tip: '翻譯是一條條詞條對著來的，專有名詞可能翻得生硬，重要的包建議自己再順一遍。'
        },
        world: {
          n: '看看自己的世界',
          lead: '這三個都是「只看不改」的，隨便點，點不壞。',
          steps: [
            '「世界觀看」：把地圖畫成一張從上往下看的圖，能拖著看、對著座標找地方。',
            '「玩家資料」：看存檔裡玩家的背包、經驗、位置，擺成一張表。',
            '「世界統計」：數一數有多少方塊、多少生物。',
            '這三個都要先放一個地圖存檔進來，沒放的時候是空的。'
          ],
          tip: '看完想動手改，先匯出一份備份再改。'
        },
        tools: {
          n: '工具中心：二十多個小工具',
          lead: '「工具中心」裡是一堆小工具，每個只幹一件小事，用完就關。',
          steps: [
            '比如：種子查詢器（給一串數字，畫出地圖大概長什麼樣）、貼圖生成器、外觀製作器、完整 NBT（鑽到存檔裡看很細的資料）、結構編輯。',
            '每個工具點進去都有說明，看不懂就試著點兩下，反正不改你的原檔案。',
            '全部在本地跑，不連網，也不會把檔案傳到別的地方。'
          ],
          tip: '工具太多不用記，用的時候現找。'
        },
        knowledge: {
          n: '知識講解：不懂就查',
          lead: '「知識講解」是查資料的地方，不用背，用到再查。',
          steps: [
            '裡面分了：指令、食物、武器裝備、方塊、生物、附魔幾類。',
            '寫包時不確定某個東西叫什麼、能幹嘛，來這看一眼比瞎試快。',
            '這些講解是隨軟體帶的，不連網也能看。'
          ],
          tip: '想找某個詞，直接用頁面查找（電腦上 Ctrl+F）。'
        },
        market: {
          n: '市場：下別人做好的東西',
          lead: '「市場」要連網：這裡能下載別人做好的包，全部免費。',
          steps: [
            '打開會先連網拉一份清單。沒網會直接告訴你沒網，不會一直轉圈。',
            '每條都能看封面、截圖、說明；合適就點下載，下完直接用。',
            '可以打分，分數只存在你這台裝置上。',
            '清單會標「支援哪個版本」，你的遊戲太舊或太新，不合適的會不顯示。'
          ],
          tip: '下載下來的也是檔案，想改就放進主頁改，改完再匯出。'
        },
        account: {
          n: '帳號：可註冊可不註冊',
          lead: '「帳號」是可選的。不註冊照樣用全部功能；註冊只是為了在五端之間認出是同一個人。',
          steps: [
            '註冊不要手機號，也不要電子郵件，點兩下就好。',
            '註冊時伺服器會給你一串 ID，那就是你的帳號；接著起一個暱稱，暱稱不能重名。',
            '生成 ID 那一步必須連網，弄完就能離線用。',
            '換手機、重裝：點「我已有 ID」，填 ID 和「恢復碼」，帳號就接回來。',
            '恢復碼一定要抄下來，丟了帳號基本找不回來。'
          ],
          tip: '不想註冊就點關閉，什麼功能都不受影響。'
        },
        ext: {
          n: '擴充：別人寫的新功能',
          lead: '「擴充」是給軟體加功能的口子：別人寫好的小外掛，裝進來就多幾個按鈕。',
          steps: [
            '外掛是一個 .mctoolbox 檔案（其實是壓縮檔改了後綴）。點「擴充」選檔案就能裝。',
            '裝之前會先檢查：包是不是完整、有沒有亂要權限，不合格直接拒絕。',
            '裝好後新功能會出現在介面上；不要了就卸載，刪乾淨。',
            '外掛是別人寫的，裝之前最好知道它從哪來。'
          ],
          tip: '官方自帶的那幾個可以先拿來試。'
        },
        cmd: {
          n: '控制台：一句話跳過去',
          lead: '介面一層層點太慢時，在控制台敲一句話就能直接到。',
          steps: [
            '敲 /jump 加一個英文名字，比如 /jump map 就是打開「世界觀看」。',
            '記不住就只敲一個 /，會列出所有能去的地方。',
            '敲 /help 看全部名字和它們對應哪個介面。',
            '名字只認英文。',
            '控制台在右下角那顆「控制台」。'
          ],
          tip: '常用的記幾個就夠：map、hub、server、errhelp。'
        },
        server: {
          n: '開伺服器',
          lead: '「伺服器」能做三件事：建檔案、管誰能幹什麼、給伺服器裝包。做完匯出一個包，丟到伺服器電腦上就能開。',
          steps: [
            '新建要填三樣：伺服器叫什麼、用哪個連接埠、最低能進哪個版本的遊戲。',
            '最低版本必須填，只能往上調，不能往回调。填低了，舊版玩家一進來就閃退或看見一片空白。',
            '名字會查重：連得上官方名單時會比一比，撞名直接讓你換一個。沒網也能建，只是這次不查。',
            '建好點匯出，得到一個壓縮檔：照裡面說明解壓到伺服器資料夾，再在遊戲「伺服器」清單填位址就能進。',
            '權限分三檔：管理員、普通玩家、訪客，隨時改。',
            '還能直接改遊戲內的世界設定（比如死掉掉不掉東西）。',
            '裝包只收 .mcpack。同一個包（看身上那串編號）版本更高會自動換掉舊的；想用舊版蓋新版，軟體不讓。',
            '一個 .mcaddon 常裝著好幾個包，匯入時會一起按規矩裝好。',
            '不想讓玩家自己裝，可以開「強制安裝」。',
            '刪除是從玩家那邊真刪掉。'
          ],
          tip: '建完別只看介面顯示成功，去遊戲裡真連一次才算成。'
        },
        conv: {
          n: '存檔互轉',
          lead: '把「手機版」（基岩版）和「電腦版」（Java 版）的地圖互相換。地形、方塊能帶過去；箱子和玩家背包不搬。',
          steps: [
            '第一次要先下轉換工具：32 位約 72 MB，64 位約 60 MB，解開佔接近 100 MB。不點就不下。',
            '下一次長期有效，之後斷網也能轉。空間不夠點「刪除」，100 MB 立刻還你。',
            '選存檔、選要轉成哪個版本，點開始，下面一行行顯示進度；完成點保存。',
            '能轉的版本從老到新都有。'
          ],
          tip: '轉之前把原存檔複製一份。超過 60 MB 會提示轉不了。'
        },
        help: {
          n: '出問題了怎麼辦',
          lead: '這個軟體報錯不說程式碼，只說人話：出了什麼事、為什麼、現在怎麼辦。',
          steps: [
            '提示有四段，從上往下讀，第一段就是結論。',
            '「重試」是不關軟體再試一次；「複製診斷資訊」是複製現場情況，發給作者最管用。',
            '「先不管」就是關掉提示，軟體不會退出。',
            '想查錯誤碼，打開「故障提示一覽」，E01 到 E19 都在。',
            '真卡死：關掉重開；還不行就把診斷資訊發給作者。'
          ],
          tip: '報錯時記一下你剛才點了什麼，這是最快的線索。'
        }
      }
    },
    en_US: {
      title: 'Guide', tag: 'guide', close: 'Close',
      prev: 'Back', next: 'Next', finish: 'Got it, start', go: 'Take me there',
      page: 'Page %s / %s', hint: 'swipe left/right to turn pages', needPack: 'Load a pack on the home screen first.',
      ch: {
        start: {
          n: 'What this thing does',
          lead: 'A small toolbox that does a bit of everything: open someone else\u2019s pack and see what is inside, change it, look at your own world, look things up, even run a server.',
          steps: [
            'Zip files, add-on packs and world saves all go in the same way \u2014 it works out what the file is by itself.',
            'No internet needed. Planes and dead zones are fine. Only world conversion downloads one tool the first time.',
            'Phone, computer and browser show the same screens, so learning one teaches you all three.',
            'Folders sit on the left (tap to go in), contents on the right (tap to read or edit).',
            'Lost? This guide has one page per topic; going through it once is usually enough.'
          ],
          tip: 'Do not feel like reading? Every page has "Take me there", which jumps straight to that screen.'
        },
        ui: {
          n: 'Making the screen comfortable',
          lead: 'The controls in the top-right are just comfort settings. Poke at them freely; they never touch your files.',
          steps: [
            'The first dropdown is colour: dark, light, or follow the system. Dark is easier at night.',
            'The second dropdown is language: what language the app speaks. Once picked, it stays.',
            'Sound turns the little click off. Nothing else changes.',
            'Fullscreen fills the screen \u2014 nicer on a TV or a desktop. Tap again to come back.',
            'The Guide button never goes away, so you can always reopen this.'
          ]
        },
        rules: {
          n: 'Three rules worth remembering',
          lead: 'Remember these three and most trouble never happens.',
          steps: [
            'Your original file is never touched. Everything happens on a copy inside the app; a new file only appears when you export.',
            'Export a spare copy before you start editing. Then a mistake costs nothing.',
            'Some screens look empty until a pack is loaded. That is normal, not broken.',
            'If the phone is out of space, the app says so instead of failing quietly.'
          ],
          tip: 'When an error appears, read it first: it says what happened and what to do next.'
        },
        load: {
          n: 'Step one: get a file in',
          lead: 'Everything revolves around one file, so loading it is always step one.',
          steps: [
            'Tap "Choose file" and pick one. Cannot find it? Tap "App storage" \u2014 that is the app\u2019s own folder, where downloaded things usually land.',
            'It understands: add-on packs (.mcpack), bundles of several packs (.mcaddon), world saves (.mcworld, .mctemplate), structures (.mcstructure), and plain zips (.zip).',
            'Folders appear on the left: tap a folder to go in, tap a file to read it. Only one level opens at first on purpose \u2014 opening a big pack all at once freezes the app.',
            'Wrong file? Tap "Choose file" again. Nothing gets damaged.'
          ],
          tip: 'Not sure what a file is? Load it and look at the names inside; that usually gives it away.'
        },
        edit: {
          n: 'Looking inside and changing things',
          lead: 'Once a pack is loaded, the editor sits on the right. What you see is what you can change.',
          steps: [
            'The toolbar has rename, delete, new file, new folder, export / save as.',
            'Open a file and edit the text directly. Ctrl+S only saves inside the app, not onto the phone yet.',
            'To add something, tap "New file", type a name and the content; it appears in the right place on the left.',
            'Changed your mind? As long as you have not exported, closing and reopening restores the original.',
            '"World stats" tells you how big the pack is and how much is inside, before you start.'
          ],
          tip: 'Change one thing at a time: edit, check, export. Then you always know which step broke it.'
        },
        newpack: {
          n: 'No pack? Make one',
          lead: 'Two buttons on the home screen are for starting from nothing: Maker and Creator studio.',
          steps: [
            'Maker walks you through it: name, type, contents, and out comes a pack you can use right away.',
            'Creator studio holds small tools: new add-on pack (blank start), texture studio (draw blocks, items, mob faces), snippet library (ready-made code to copy and tweak).',
            'What you make lands on the home screen like any loaded pack, ready to edit and export.',
            'Stuck? Come back to this page, or look the word up under Knowledge.'
          ],
          tip: 'For a first try, make the smallest possible pack (a name and one picture), finish the whole loop, then add more.'
        },
        export: {
          n: 'Getting it out and into the game',
          lead: 'Editing is one thing, using it is another. Everything ends with Export.',
          steps: [
            'Tap "Export / save as". A new file appears; the original stays untouched.',
            'On a phone it usually lands in Downloads; on a computer, wherever you chose.',
            'To install it: tap the file in your file manager and choose "Open with Minecraft". The game installs it.',
            'World files then show up in the game\u2019s world list \u2014 that is your edited version.',
            'Always test once: if it opens in the game and the change is there, you are done.'
          ],
          tip: 'Exporting the same pack many times makes a pile of files. Put the date in the name or you will lose track.'
        },
        l10n: {
          n: 'Turning an English pack into Chinese',
          lead: 'Most packs by other people are in English. These two buttons translate the text, or swap weird codes back to the game\u2019s real names.',
          steps: [
            'Add-on localization writes a Chinese copy of the English text into the pack. In a Chinese game it then reads Chinese.',
            'Name fixes takes the block and item codes that look like gibberish and replaces them with the official translated names.',
            'Blocks added by newer game versions work too: names are looked up from the official list on the spot.',
            'Still English? The game language is probably not Chinese, or the pack never had anything but English.'
          ],
          tip: 'Translation goes entry by entry, so odd names can sound stiff. Give important packs a read-through.'
        },
        world: {
          n: 'Looking at your world',
          lead: 'These three only look. Nothing is changed, so press anything.',
          steps: [
            'World view draws your map seen from above. Drag around, match coordinates, find where home is.',
            'Player data shows inventory, XP and position for each player as a table.',
            'World stats counts blocks and mobs, so you know if this is a hut or a megaproject.',
            'All three need a world save loaded first; otherwise they are empty.'
          ],
          tip: 'If you plan to edit afterwards, export a backup first. World files are hard to repair.'
        },
        tools: {
          n: 'Tool hub: twenty-odd small tools',
          lead: 'The tool hub is a pile of small tools. Each does one little job and closes when done.',
          steps: [
            'Examples: seed finder (type a number, see roughly what that world looks like), texture studio, skin studio, full NBT (dig into very fine details of a save), structure editor.',
            'Every tool explains itself. If unsure, just try it \u2014 your original file is safe.',
            'Everything runs on your device, offline. Nothing is uploaded anywhere.'
          ],
          tip: 'No need to memorise them. Open the hub when you need one; each has a one-line description.'
        },
        knowledge: {
          n: 'Knowledge: look it up',
          lead: 'Knowledge is the reference shelf. Nothing to memorise; look it up when needed.',
          steps: [
            'It covers commands, food, weapons and armour, blocks, mobs and enchantments.',
            'When you are not sure what something is called or does, one look here beats guessing.',
            'It ships with the app and works offline.'
          ],
          tip: 'Use the page search (Ctrl+F on a computer) instead of scrolling.'
        },
        market: {
          n: 'Market: download what others made',
          lead: 'The market needs the internet. Everything there is free.',
          steps: [
            'It fetches a list when opened. With no network it says so instead of spinning forever.',
            'Each entry shows a cover, screenshots and a description. Tap download and it is ready to use.',
            'You can rate things; your ratings stay on this device only.',
            'Entries say which game version they are for. Ones that do not fit your version are hidden, so you never download something that will not open.'
          ],
          tip: 'What you download is just a file. Load it on the home screen to edit, then export.'
        },
        account: {
          n: 'Account: optional',
          lead: 'An account is optional. Everything works without one; it only lets your phone, computer and browser recognise the same person.',
          steps: [
            'No phone number, no email. Two taps.',
            'The server hands you an ID, which is your account; then you pick a display name, unique among everyone.',
            'Creating the ID needs the internet; after that it works offline.',
            'New phone or reinstall: tap "I already have an ID" and enter the ID plus the recovery code.',
            'Write the recovery code down. Lose it and the account is gone.'
          ],
          tip: 'Do not want one? Just close it. No feature is affected.'
        },
        ext: {
          n: 'Extensions: features others wrote',
          lead: 'Extensions are how other people add features: install a small plug-in and a few new buttons appear.',
          steps: [
            'A plug-in is a .mctoolbox file (a zip with a different ending). Open Extensions, pick the file, done.',
            'Before installing, the app checks the pack is complete and does not ask for strange permissions. Bad ones are refused outright.',
            'New features show up in the interface; uninstall removes them cleanly.',
            'Plug-ins are written by other people, so know where yours came from.'
          ],
          tip: 'Start with the official ones, then branch out.'
        },
        cmd: {
          n: 'Console: one line to anywhere',
          lead: 'When tapping through screens is too slow, type one line in the console.',
          steps: [
            'Type /jump plus the English name, e.g. /jump map opens World view.',
            'Cannot recall a name? Type just / and the list appears, filtering as you type.',
            '/help lists every name and the screen it opens.',
            'Only English names work.',
            'The console lives on the Console button at the bottom right.'
          ],
          tip: 'Four worth memorising: map, hub, server, errhelp.'
        },
        server: {
          n: 'Running a server',
          lead: 'The server panel does three jobs: build a server profile, decide who may do what, and install packs. Then you export a bundle and drop it on the server machine.',
          steps: [
            'Creating asks for three things: the server name, the port (a number others use to reach you) and the oldest game version allowed in.',
            'That version is required and may only go up, never down. Set it too low and old clients crash or see nothing but blank space.',
            'The name is checked for duplicates: when the public list is reachable your name is compared with everyone else\u2019s, and a clash makes you pick another. Offline still works, just without the check.',
            'Export gives you a zip. Follow the notes inside, unpack it into the server folder, then add the address in the game\u2019s server list.',
            'Three permission levels: admin (does anything), member (plays normally), visitor (looks only). Changeable any time.',
            'World settings are editable right here, like whether items drop on death.',
            'Packs accept .mcpack only. Same pack (same serial number on it) with a higher version replaces the old one automatically; installing an older version over a newer one is refused, to protect the server.',
            'One .mcaddon often carries several packs; importing installs them all by the same rules.',
            'To stop players installing things themselves, turn on force-install: whoever joins gets the server packs automatically.',
            'Deleting removes the pack from players for real, not just hides it.'
          ],
          tip: 'Do not trust the success message. Join once from the game; only then is it really done.'
        },
        conv: {
          n: 'World conversion',
          lead: 'Swaps worlds between the phone edition (Bedrock) and the computer edition (Java). Terrain and blocks come along; chest contents and player inventories do not.',
          steps: [
            'The first use downloads a converter: about 72 MB on 32-bit phones, 60 MB on 64-bit, roughly 100 MB unpacked. Nothing downloads until you ask.',
            'One download lasts. Works offline afterwards. Short on space? Delete it and that 100 MB comes straight back; other features do not care.',
            'Pick a world, pick the version to convert to, press start, watch the progress lines, then save. The file lands in Downloads.',
            'Targets run from old versions to new ones; choose the one your game matches.'
          ],
          tip: 'Copy the original world first. Files over 60 MB are refused; split them before trying.'
        },
        help: {
          n: 'When something goes wrong',
          lead: 'Errors here are plain sentences, not code: what happened, why, what to do now, what happens if you close it.',
          steps: [
            'Four paragraphs appear. Read from the top; the first one is the conclusion.',
            'Retry tries again without restarting. Copy diagnostics puts the details on your clipboard \u2014 the most useful thing to send the author.',
            'Dismiss closes the message. The app does not quit and everything else keeps working.',
            'To look up a code, open the fault list: E01 through E19.',
            'Truly stuck? Close and reopen. Still stuck? Send the diagnostics.'
          ],
          tip: 'Note what you tapped just before the error; that is the fastest clue.'
        }
      }
    }
  };

  /* 每页后面补的一段「再多说两句」：讲细节、举例子、说会看到什么 */
  var MORE_T = { zh_CN: '再多说两句', zh_TW: '再多說兩句', en_US: 'A bit more detail' };
  var MORE = {
    zh_CN: {
      start: [
        '它不挑系统：安卓手机、Windows 电脑、Linux、还有浏览器里打开，都能用同一套东西。',
        '装一次就行。以后不连网也能用，只有你主动点联网的东西（市场、注册账号、存档互转第一次）才需要网络。'
      ],
      ui: [
        '两个下拉长得一样，但一个是颜色、一个是语言，别弄混：左边是颜色，右边是语言。',
        '换了语言，按钮、提示、连这份指导都会一起换，不用关掉重开。'
      ],
      rules: [
        '「导出」和「另存」是同一个按钮，点它会问你放哪儿、叫什么名字。',
        '改的东西先暂存在软件里，手机后台被系统清掉可能就没了，所以改完尽快导出。'
      ],
      load: [
        '放进来以后会显示一行「就绪：…」，那是在告诉你它认识哪些格式。',
        '一个大包常常套着好几层文件夹，别一上来全点开，一层层走不容易迷路。'
      ],
      edit: [
        '点文件是「看」，改内容直接在编辑框里打字；没有单独的保存按钮，靠 Ctrl+S 和最后的导出。',
        '在这份包里删掉的东西救不回来，删之前先导出一份放着。'
      ],
      newpack: [
        '新建出来的包，和你从外面放进来的一样，都排在主页那一栏，可以随时切换。',
        '贴图生成器画好的图会直接放进包里，不用另外开画图软件再倒进来。'
      ],
      export: [
        '导出时可以顺手改名，建议写成「包名-日期」，过几天一眼就知道哪个新。',
        '装进游戏以后不想要了，在游戏的设置里把那个包删掉就行，不会连累别的包。'
      ],
      l10n: [
        '汉化只动文字，不动贴图、不动玩法，所以老存档照样能用。',
        '有些包的文字是直接写进代码里的，汉化找不到东西，那就只能手工改。'
      ],
      world: [
        '地图很大时画图要等几秒，界面会显示进度，不是卡死，等它画完。',
        '玩家数据是只看不改的。真要改数值得用更深的工具，风险高，先备份。'
      ],
      tools: [
        '工具之间互不影响，一个工具里弄坏了不会连累别的功能。',
        '有些工具会把结果存成文件，存到哪儿它会告诉你，一般就在「下载」里。'
      ],
      knowledge: [
        '这里的讲解是写给人看的，所以游戏里的东西都尽量用日常说法解释。',
        '查不到的东西，可以去「市场」看看有没有人做过相关的包。'
      ],
      market: [
        '下载要走网络，网慢的时候会等一会儿，界面上有状态，别连着点好几次。',
        '下回来的包你也能改，但改完别当成原版再发出去。'
      ],
      account: [
        '账号只记在这一台设备上，卸载软件就没了，所以恢复码一定要留。',
        '不注册一样能用市场和全部工具，账号只是让你几台设备对上号。'
      ],
      ext: [
        '插件出问题，先把插件卸了试试，很多时候是它和现在这个版本对不上。',
        '来源不明的插件别装，它能看到你软件里的东西。'
      ],
      cmd: [
        '指令不分大小写，/JUMP MAP 和 /jump map 是一个意思。',
        '输错了它会说没找到，还会猜你想去哪个，照着给的提示改就行。'
      ],
      server: [
        '端口就是一串数字，一起玩的人靠它找到你的电脑，别和别的软件用同一个。',
        '服务器跑在电脑上，电脑一关就进不去了，这跟软件没关系。',
        '给服务器装的包，玩家进来会自动下载，包大的第一次会等一会儿。'
      ],
      conv: [
        '转换是「地形搬家」，不是「整个存档搬家」：房子在，箱子里的东西不在。',
        '先在备份存档上试一次，确认没问题，再用在你真在乎的那个世界上。'
      ],
      help: [
        '提示里的错误码（E01…）是给作者看的编号，你只用看那几段人话。',
        '同一个问题反复出现，把诊断信息存下来，下次直接发，不用重新描述一遍。'
      ]
    },
    zh_TW: {
      start: [
        '它不挑系統：安卓手機、Windows 電腦、Linux、瀏覽器裡打開，都能用同一套。',
        '裝一次就好。以後不連網也能用，只有你主動點聯網的東西（市場、註冊、存檔互轉第一次）才需要網路。'
      ],
      ui: [
        '兩個下拉長得一樣：左邊是顏色，右邊是語言，別弄混。',
        '換了語言，按鈕、提示和這份指導都會一起換，不用重開。'
      ],
      rules: [
        '「匯出」和「另存」是同一個按鈕，點它會問你放哪裡、叫什麼名字。',
        '改動先暫存在軟體裡，後台被清掉可能就沒了，改完儘快匯出。'
      ],
      load: [
        '放進來後會顯示一行「就緒：…」，那是它在說它認識哪些格式。',
        '大包常套好幾層資料夾，一層層走不容易迷路。'
      ],
      edit: [
        '點檔案是看，改內容直接在編輯框打字，靠 Ctrl+S 和最後的匯出。',
        '在這份包裡刪掉的東西救不回來，刪之前先匯出一份。'
      ],
      newpack: [
        '新建的包和外面放進來的一樣，都排在主頁那一欄。',
        '貼圖生成器畫好的圖會直接放進包裡，不用另外開畫圖軟體。'
      ],
      export: [
        '匯出時可以改名，建議寫成「包名-日期」。',
        '裝進遊戲後不想要了，在遊戲設定裡刪掉那個包就好。'
      ],
      l10n: [
        '漢化只動文字，不動貼圖和玩法，老存檔照樣能用。',
        '有些包的文字寫在程式裡，漢化找不到東西，只能手工改。'
      ],
      world: [
        '地圖很大時畫圖要等幾秒，介面會顯示進度，不是卡死。',
        '玩家資料是唯讀的，要改數值得用更深的工具，先備份。'
      ],
      tools: [
        '工具之間互不影響，一個弄壞了不會連累別的。',
        '有些工具會把結果存成檔案，存哪會告訴你，一般在「下載」。'
      ],
      knowledge: [
        '講解是寫給人看的，遊戲裡的東西盡量用日常說法解釋。',
        '查不到就去「市場」看看有沒有相關的包。'
      ],
      market: [
        '下載要走網路，網慢會等一下，介面有狀態，別重複點。',
        '下回來的包你也能改，但改完別當成原版發出去。'
      ],
      account: [
        '帳號只記在這台裝置上，卸載就沒了，恢復碼一定要留。',
        '不註冊一樣能用市場和全部工具，帳號只是讓幾台裝置對上號。'
      ],
      ext: [
        '外掛出問題，先把它卸掉試試，常常是和現在這版對不上。',
        '來源不明的外掛別裝。'
      ],
      cmd: [
        '指令不分大小寫，/JUMP MAP 和 /jump map 一樣。',
        '輸錯了會說沒找到，還會猜你想去哪。'
      ],
      server: [
        '連接埠是一串數字，一起玩的人靠它找到你的電腦。',
        '伺服器跑在電腦上，電腦關了就進不去。',
        '給伺服器裝的包，玩家進來會自動下載，包大的第一次會等。'
      ],
      conv: [
        '轉換是地形搬家，不是整個存檔搬家：房子在，箱子裡的不在。',
        '先在備份存檔上試一次，確認沒問題再用在重要的世界上。'
      ],
      help: [
        '錯誤碼是給作者看的編號，你只看那幾段人話。',
        '同一個問題反覆出現，把診斷資訊存下來，下次直接發。'
      ]
    },
    en_US: {
      start: [
        'It does not care about the system: Android, Windows, Linux or a browser all run the same thing.',
        'Install once. After that it works offline; only online features (market, account, first conversion) need a connection.'
      ],
      ui: [
        'The two dropdowns look alike: left is colour, right is language.',
        'Switching language changes buttons, messages and this guide at once; no restart.'
      ],
      rules: [
        'Export and Save as are the same button; it asks where to put the file and what to call it.',
        'Edits sit in memory until exported, so export soon instead of leaving them there.'
      ],
      load: [
        'A loaded file shows a "ready" line listing the formats it understands.',
        'Big packs nest several folders deep; take them one level at a time.'
      ],
      edit: [
        'Tapping a file reads it; changes go straight into the editor and ride on Ctrl+S plus export.',
        'Deleting inside a pack is permanent, so export a spare first.'
      ],
      newpack: [
        'Anything you create sits in the same home list as loaded packs.',
        'Pictures drawn in texture studio go straight into the pack.'
      ],
      export: [
        'Rename while exporting; "name-date" keeps versions apart.',
        'To remove an installed pack later, delete it in the game settings.'
      ],
      l10n: [
        'Localization touches text only, never textures or behaviour, so old worlds keep working.',
        'When the text is baked into code, localization finds nothing and the pack needs manual work.'
      ],
      world: [
        'Huge worlds take a few seconds to draw; a progress bar shows, so it is not frozen.',
        'Player data is read-only; editing numbers needs deeper tools and a backup first.'
      ],
      tools: [
        'Tools never affect each other; breaking one leaves the rest fine.',
        'Some tools save results to a file and tell you where, usually Downloads.'
      ],
      knowledge: [
        'The writing is for people, so game things get everyday words.',
        'If it is not there, the market may have a pack about it.'
      ],
      market: [
        'Downloads need the network and may take a moment; do not tap twice.',
        'Downloaded packs can be edited, but do not pass them off as originals.'
      ],
      account: [
        'The account lives on this device; uninstalling loses it, so keep the recovery code.',
        'Without one you still get the market and every tool; it only links your devices.'
      ],
      ext: [
        'If an extension misbehaves, uninstall it first; it usually does not match this version.',
        'Skip extensions whose source you do not know.'
      ],
      cmd: [
        'Commands ignore case: /JUMP MAP equals /jump map.',
        'A typo gets a not-found message plus suggestions.'
      ],
      server: [
        'The port is just a number others use to reach your machine.',
        'The server runs on a computer; shut it down and nobody gets in.',
        'Packs installed on the server download automatically on first join; big ones take a moment.'
      ],
      conv: [
        'Conversion moves terrain, not the whole save: builds come, chest contents do not.',
        'Try it on a copy first, then on the world you actually care about.'
      ],
      help: [
        'Error codes are for the author; you only need the plain sentences.',
        'If the same error keeps returning, save the diagnostics and send them next time.'
      ]
    }
  };

  var CSS = '' +
    '*{box-sizing:border-box}' +
    '.gmask{position:fixed;inset:0;z-index:2147483072;background:var(--bg,#0b0f15);display:none;' +
    'flex-direction:column;color:var(--fg,#e8edf5);font:13px/1.6 system-ui,-apple-system,sans-serif}' +
    '.gmask.on{display:flex}' +
    '.ghead{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:11px 12px;' +
    'padding-top:calc(11px + env(safe-area-inset-top,0px));border-bottom:1px solid var(--line,#2c3340);background:var(--modalbg,#161d27)}' +
    '.ghead b{font-size:14px}.ghead .tag{font:11px/1 ui-monospace,Menlo,monospace;padding:3px 7px;border-radius:6px;' +
    'background:rgba(31,194,172,.16);color:var(--dir,#9dc0ff);border:1px solid rgba(31,194,172,.32)}' +
    '.ghead .sp{flex:1 1 auto}' +
    '.ghead button{border:1px solid var(--line,#2c3340);background:transparent;color:var(--fg2,#c7d0dd);border-radius:8px;' +
    'padding:7px 12px;font:12px/1 system-ui;cursor:pointer}' +
    '.chips{flex:0 0 auto;display:flex;gap:6px;overflow:auto;padding:9px 12px;border-bottom:1px solid var(--line,#232c3a);' +
    'background:var(--bg2,#0f141b);scrollbar-width:none}.chips::-webkit-scrollbar{display:none}' +
    '.chips button{flex:0 0 auto;border:1px solid var(--line,#2c3340);background:var(--modalbg,#161d27);color:var(--sub,#8b94a5);border-radius:999px;' +
    'padding:6px 11px;font:12px/1 system-ui;cursor:pointer;white-space:nowrap}' +
    '.chips button.on{border-color:var(--primary,#2f7df6);background:rgba(31,194,172,.18);color:var(--fg,#cfe1ff)}' +
    '.gbody{flex:1 1 auto;overflow:auto;-webkit-overflow-scrolling:touch;padding:14px 12px 18px;' +
    'max-width:820px;margin:0 auto;width:100%}' +
    '.gcard{border:1px solid var(--line,#2c3340);border-radius:14px;background:var(--panel3,#121821);padding:14px}' +
    '.gno{font:11px/1 ui-monospace,Menlo,monospace;color:var(--muted2,#7f8ea4);letter-spacing:.08em}' +
    '.gcard h3{margin:6px 0 8px;font-size:17px}' +
    '.glead{margin:0 0 10px;color:var(--fg,#cfe1f5);font-size:13.5px}' +
    '.gcard ol{margin:0;padding-left:20px;color:var(--fg2,#b9c5d4)}' +
    '.gcard li{margin:7px 0}' +
    '.gtip{margin:11px 0 0;padding:9px 11px;border-radius:10px;border:1px solid var(--tipbd,#a9822f);' +
    'background:var(--tipbg,rgba(169,130,47,.12));color:var(--tiptx,#f0d493);font-size:12.5px}' +
    '.gmore{margin:10px 0 0;padding:9px 2px 0;border-top:1px dashed var(--line,#2c3340)}' +
    '.gmore b{display:block;margin:2px 0 0;font-size:12px;color:var(--sub,#8b98ab);font-weight:600;letter-spacing:.02em}' +
    '.gmore p{margin:8px 0 0;color:var(--fg2,#a9b6c7);font-size:12.8px;line-height:1.72}' +
    '.gimpl{margin:11px 0 0;padding:10px 12px;border:1px solid var(--line,#2c3340);border-left:2px solid #46679a;' +
    'border-radius:10px;background:var(--code,#0e131b)}' +
    '.gimpl b{display:block;font-size:11.5px;color:var(--dir,#8fb0d8);font-weight:600;letter-spacing:.03em}' +
    '.gimpl p{margin:8px 0 0;color:var(--fg2,#a3b1c4);font-size:12.5px;line-height:1.72;overflow-wrap:anywhere;word-break:break-word}' +
    '.grow{display:flex;gap:8px;margin-top:11px;flex-wrap:wrap}' +
    '.gbtn{border:1px solid var(--line,#2c3340);background:var(--modalbg,#161d27);color:var(--fg2,#c7d0dd);border-radius:9px;padding:9px 13px;' +
    'font:12.5px/1 system-ui;cursor:pointer}.gbtn.pri{border-color:var(--primary,#2f7df6);background:var(--primary,#2f7df6);color:#fff;font-weight:600}' +
    '.gbtn.go{border-color:var(--okbd,#2f8f6a);background:var(--okbg,rgba(47,143,106,.16));color:var(--oktx,#9fe6c4)}' +
    '.gfoot{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:9px 12px;' +
    'padding-bottom:calc(9px + env(safe-area-inset-bottom,0px));border-top:1px solid var(--line,#2c3340);background:var(--modalbg,#161d27)}' +
    '.gfoot .sp{flex:1 1 auto}.gfoot .pg{font-size:12px;color:var(--sub,#8b98ab)}' +
    '.gfoot button{border:1px solid var(--line,#2c3340);background:var(--logbg,#101720);color:var(--fg2,#c7d0dd);border-radius:9px;' +
    'padding:9px 14px;font:12.5px/1 system-ui;cursor:pointer}.gfoot button.pri{border-color:var(--primary,#2f7df6);background:var(--primary,#2f7df6);color:#fff;font-weight:600}' +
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
    var extra = (MORE[lang()] && MORE[lang()][id]) || [];
    var implPack = (window.MCTGuideImpl && window.MCTGuideImpl[lang()]) || (window.MCTGuideImpl && window.MCTGuideImpl.zh_CN) || null;
    var impl = (implPack && implPack.ch && implPack.ch[id]) || [];
    var html = '<div class="gcard">' +
      '<div class="gno">' + String(idx + 1).padStart(2, '0') + ' / ' + ORDER.length + '</div>' +
      '<h3>' + esc(ch.n) + '</h3>' +
      '<p class="glead">' + esc(ch.lead) + '</p>' +
      '<ol>' + ch.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      (ch.tip ? '<div class="gtip">' + esc(ch.tip) + '</div>' : '') +
      (extra.length ? '<div class="gmore"><b>' + esc(MORE_T[lang()] || MORE_T.zh_CN) + '</b>' + extra.map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('') + '</div>' : '') +
      (impl.length ? '<div class="gimpl"><b>' + esc(implPack.title || '') + '</b>' + impl.map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('') + '</div>' : '') +
      (goCmd ? '<div class="grow"><button class="gbtn go" type="button" id="ggo">' + esc(t.go) + ' →</button></div>' : '') +
      '</div>' +
      '<p style="color:var(--muted2,#7f8ea4);font-size:11.5px;margin:10px 2px 0">' + esc(t.hint) + '</p>';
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
