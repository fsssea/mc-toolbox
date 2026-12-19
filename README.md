
## 开源：MC TTS

朗读模块已单独开源在 [`tts/`](tts/README.md) —— 纯 JavaScript 离线语音合成引擎，零采样、零依赖、断网可用，552 KB 支持 33 种语言。原理与参数见 [docs/PRINCIPLES.md](tts/docs/PRINCIPLES.md)、[docs/PARAMS.md](tts/docs/PARAMS.md)，示例页 [`tts/demo/index.html`](tts/demo/index.html) 双击即跑。

## 市场

右上角「市场」联网读 `market/catalog.json`，条目全部免费，规则与上架流程见
[docs/MARKET.md](docs/MARKET.md)。

## 官网与下载

- 官网：https://mctoolbox.pages.dev/
- **哔哩哔哩唯一官方账号**：[@一只想飞的巨型大嘴花](https://space.bilibili.com/3546753368329112/)（space id `3546753368329112`，唯一发布渠道，同名账号均非官方）
- **基岩版好友**：`PopTurtle539570`（创始人一号，好友申请默认接受）
- 网页版：https://mctoolbox.pages.dev/app/
- **反馈中心（报 bug / 提建议的唯一官方入口）**：https://mctoolbox.pages.dev/feedback/
- 漏洞看板：https://mctoolbox.pages.dev/feedback/#board
- 漏洞档案：`https://fsssea.github.io/mc-toolbox/feedback/bug-N/`（第一条反馈为 BUG-1，编号固定不变；每条记录标注六种状态之一 ——「重要 · 待修 / 病又复发了 / 正在修复 / 已修复 / 设计的特性 / 不存在的漏洞」——以及受影响版本区间与修复版本）

- **管理台（管理员定级 / 席位名册）**：https://mctoolbox.pages.dev/feedback/admin/

漏洞数据在 `feedback/bugs.json`，页面由 `feedback/tools/gen_bugs.py` 生成：登记一条新漏洞 → 改 JSON → 跑脚本 → 提交 `feedback/bug-N/index.html`。

新提交的漏洞先处于「待定 · 等待定级」这一预状态，由管理员从六种正式状态里定级后才进入看板排序。

### 管理员体系（席位制 · 提案制）

- 名册与规则写在 `feedback/admins.json`：`seats: 10`、`wrong_call_limit: 10`、两位创始人为最高管理员（不占席位）。两位创始人目前共用同一个 GitHub 账号 `@fsssea`（没有多余的第二个账号），提案正文以 `F1` / `F2` 署名区分身份。
- 反馈站开放注册后**前 10 位通过审核的申请者**获得管理员权限；申请与定级都通过 GitHub Issue 提案（`admin-request` / `status-vote` / `admin-strike` / `admin-revoke`），由创始人复核后改写 `admins.json` 生效。
- 管理员唯一的权力是把「待定」漏洞定级为六种状态之一，并写明依据；不能下架、不能改标题、不能封人。
- 定级被创始人驳回一次记 1 次误判，**超过 10 次（第 11 次起）永久取消管理员权限**，不可重新申请；席位撤销后不回收、不补位，名册公开可复核。
- 站点是纯静态页，没有后端与登录，页面只负责登记与生成提案，**不会伪造登录或权限**。
- **最新 1.2.9.7 正式版下载**：https://mctoolbox.pages.dev/dl/ （五端 + 网页版，含 SHA-256 与分卷校验）
- 已归档版本：https://github.com/fsssea/mc-toolbox/releases

> **语言 / Languages**：官网、下载页、扩展文档、反馈站与 5 个工具页都支持 **33 种语言**。首页和反馈站在导航栏切换，其余页面在右下角切换；也可以用 `?lang=xx_XX` 固定，例如 `https://mctoolbox.pages.dev/?lang=ja_JP`。
>
> [简体中文](https://mctoolbox.pages.dev/?lang=zh_CN) · [繁體中文](https://mctoolbox.pages.dev/?lang=zh_TW) · [English](https://mctoolbox.pages.dev/?lang=en_US) · [English (UK)](https://mctoolbox.pages.dev/?lang=en_GB) · [日本語](https://mctoolbox.pages.dev/?lang=ja_JP) · [한국어](https://mctoolbox.pages.dev/?lang=ko_KR) · [Français](https://mctoolbox.pages.dev/?lang=fr_FR) · [Deutsch](https://mctoolbox.pages.dev/?lang=de_DE) · [Español](https://mctoolbox.pages.dev/?lang=es_ES) · [Español (Latinoamérica)](https://mctoolbox.pages.dev/?lang=es_MX) · [Português (Brasil)](https://mctoolbox.pages.dev/?lang=pt_BR) · [Português (Portugal)](https://mctoolbox.pages.dev/?lang=pt_PT) · [Русский](https://mctoolbox.pages.dev/?lang=ru_RU) · [Italiano](https://mctoolbox.pages.dev/?lang=it_IT) · [Polski](https://mctoolbox.pages.dev/?lang=pl_PL) · [Türkçe](https://mctoolbox.pages.dev/?lang=tr_TR) · [Nederlands](https://mctoolbox.pages.dev/?lang=nl_NL) · [Svenska](https://mctoolbox.pages.dev/?lang=sv_SE) · [Dansk](https://mctoolbox.pages.dev/?lang=da_DK) · [Norsk bokmål](https://mctoolbox.pages.dev/?lang=nb_NO) · [Suomi](https://mctoolbox.pages.dev/?lang=fi_FI) · [Čeština](https://mctoolbox.pages.dev/?lang=cs_CZ) · [Magyar](https://mctoolbox.pages.dev/?lang=hu_HU) · [Română](https://mctoolbox.pages.dev/?lang=ro_RO) · [Български](https://mctoolbox.pages.dev/?lang=bg_BG) · [Ελληνικά](https://mctoolbox.pages.dev/?lang=el_GR) · [Українська](https://mctoolbox.pages.dev/?lang=uk_UA) · [Bahasa Indonesia](https://mctoolbox.pages.dev/?lang=id_ID) · [Tiếng Việt](https://mctoolbox.pages.dev/?lang=vi_VN) · [ไทย](https://mctoolbox.pages.dev/?lang=th_TH) · [العربية](https://mctoolbox.pages.dev/?lang=ar_SA) · [עברית](https://mctoolbox.pages.dev/?lang=he_IL) · [हिन्दी](https://mctoolbox.pages.dev/?lang=hi_IN)
>
> 各语言的词表文件、键数与 RTL 见 [LANGUAGES.md](LANGUAGES.md)；英文说明见 [README.en.md](README.en.md)。

![Verify](https://github.com/fsssea/mc-toolbox/actions/workflows/verify.yml/badge.svg)

# MC工具箱 1.2.9.7（正式版 · BUILD 158）

## 经典版 × 五端（1.2.9.7 / BUILD 158 / Android versionCode 159）

| 版本 | Android | Windows | Linux | Web |
| --- | --- | --- | --- | --- |
| 经典版 · `com.doubao.mctoolbox` | [APK](https://mctoolbox.pages.dev/dl/#android) | [ZIP](https://mctoolbox.pages.dev/dl/#windows) | [TAR.GZ](https://mctoolbox.pages.dev/dl/#linux) · [DEB](https://mctoolbox.pages.dev/dl/#deb) | [PWA](https://mctoolbox.pages.dev/app/) |

1.2.9.7 是**正式版**：beta3～beta47 共 45 个内测版的成果整合为一个版本，不再带 `-beta` 后缀。包体随每次构建更新，校验值以下载页为准。
APK 单文件 99.2 MB 超过 GitHub 100 MiB 上限，仓库与镜像页按分卷提供，Windows ZIP 与 TAR.GZ 同样分卷。

JAVA 重制版（`com.mctoolbox.java`）与 C++ 重制版（`com.mctoolbox.cpp`）仍在内部开发，
**暂不对外发布**，因此不在下载表中提供链接。三个 `applicationId` 互不相同，日后正式发布时可同机共存。


一个完全离线的 Minecraft 工具箱：安卓 APK（WebView + Java 桥）、Windows / Linux Electron 桌面版、网页 PWA，同一套前端。

## 功能

- 附加包 / 地图 / 皮肤 / 披风 / 结构 / 存档浏览与编辑
- 基岩版存档互转、Java NBT / region 读写、附加包 ⇄ 模组转换
- 附加包汉化（内嵌 `tianji-turn-addon` 最新版：`.lang`、JSON UI、脚本硬编码、运行时翻译与世界存档，离线运行）
- `@minecraft/server` 与 `@minecraft/server-ui` 脚本模拟器
- 离线 Script API 文档与脚本体检器
- 英文代码视图：`level.dat` 的 NBT 摊成「类型 路径 = 值」明文，保存自动编码回二进制
- `.mcstructure` 四视图：切片可视化、原二进制位、十进制字节、十六进制字节、纯英文代码；字节视图 4KB 分页，写入只改当前页，支持保存回包与导出
- 长字段自动换行：超长世界名与 byte 数组按窗口宽度折行，手机端无需横向拖动
- db 文件级编辑：非 NBT 文件按 0x 偏移列出英文串，支持十进制字节就地编辑与 4KB 分页
- 代码编辑器：行号、当前行、行列状态、语法高亮、自动换行开关（只影响显示）
- 33 种语言界面，扩展包可自带语言包，名称 / 简介 / 工具标题跟随系统语言
- **更新日志朗读**：声音由本机实时合成（声门脉冲源 + 四级共振峰级联），33 种语言都能读，不联网、不调系统语音、不上传文字
- **方言朗读**：粤语（广州话）、四川话、河南话、东北话、陕西话，默认关闭，只在中文界面手动选择
- 原版物品 / 方块 / 实体 1907 条 ID 的 33 种语言官方译名；存档视图内直接显示方块名
- 区块视图：地表俯视、按 Y 切层、逐格换方块，保存只写新文件
- 主题、语言跟随系统；投屏全屏；键鼠快捷键；按钮音效
- 安卓应用专属目录 `/storage/emulated/0/Android/data/com.doubao.mctoolbox/`
- 网页版支持安装到桌面与离线缓存（HTTPS 或 localhost）

## 更新日志

见 [CHANGELOG.md](CHANGELOG.md)。最新一条是 1.2.9.7：主界面新增原版知识专区（指令、44 种食物、49 件武器与装备，图标运行时取自官方开源贴图仓）、能真正改存档的区块编辑器（基岩 LevelDB 与 Java region）、3D 种子查询与结构内外视图、45 条更新日志 × 33 种语言。
再往前：1.2.9.3.3 去掉启动动画、直接显示当版日志；1.2.9.3 区块视图并入文字索引；1.2.9.2 因包体问题撤回；1.2.9 接入文字索引；1.2.5 把启动动画换成 mp4。

## 目录

```
index.html / style.css / assets_app.js   主界面（打包后位于 assets/）
assets/                                  Web 前端、离线依赖、语言包与更新日志
assets/js/tts/                           朗读引擎：共振峰合成、33 语言音素表、粤拼与官话规则
assets/lang/                             33 种界面语言包 + vanilla/ 原版译名表
assets/update_log/                       各版更新日志全文（33 种语言）
assets/tools/                            文字索引 / 区块编辑器子应用
src/                                     1.2.4 及更早的前端模块源码（之后直接在 assets/ 维护，见 src/README.md）
android/                                 AndroidManifest、Java 桥、资源（经典版）
kernel/cpp/                              C++ 内核（自写 inflate/deflate、zip、brarchive、converter、CLI、GTK 界面）
kernel/java/mct/                         Java 内核（Brarchive / Converter / Tool / Gui）
kernel/android/                          JAVA / C++ 两版安卓端工程 + build-android.sh
build.sh                                 Android 构建
windows/                                 Electron 主进程与打包脚本
linux/                                   Linux Electron 打包脚本
```

## 构建 Android

```bash
export JAVA_HOME=/path/to/jdk-17
export ANDROID_SDK=/path/to/android-sdk
export MCBE_KEYSTORE=/path/to/your.keystore   # 可选；不填则生成临时调试签名
bash build.sh
```

要求 build-tools 34.0.0、platforms/android-35。产物为 `MCBE工具箱.apk`。

## 构建 Linux

```bash
cd linux
npm install
npm start     # 开发运行
npm run dist  # 生成 dist/ 下的 Linux 包
```

## 构建 Windows

```bash
cd windows
npm install
npm start     # 开发运行
npm run dist  # 生成 dist/ 下的 Windows 包
```

`npm run sync` 会把根目录 `assets/` 同步进 `windows/assets/` 或 `linux/assets/`。

## 网页版 / PWA

把 `assets/` 作为静态站点根目录部署即可；`assets/sw.js` 是构建时生成的离线缓存清单。PWA 安装与 Service Worker 需要 HTTPS 或 localhost。

## 汉化实现方式

「附加包汉化」由上游开源项目 **tianji-turn-addon** 提供，本项目只做嵌入与离线适配，不声称自研：

- 上游：https://github.com/zanesu154-rgb/tianji-turn-addon
- 作者：B 站「天际译栈_栈主」（GitHub `zanesu154-rgb`）
- 固定版本：`f2c3165`（2026-11-21，页面版本 `v2026.11.21-90`）
- 许可：MIT，完整文本见 `assets/i18n/LICENSE`

代码位置与入口：

1. `assets/i18n/` 是上游的完整副本，保留其 `README.md`、`CHANGELOG.md`、`LICENSE` 与源码结构。
2. 主界面「附加包汉化」按钮由 `assets/js/addon-i18n.js` 接管，以全屏 iframe 打开 `assets/i18n/index.html`。
3. 上游能力原样保留：`.lang` 提取与补全、JSON UI、脚本硬编码、运行时翻译、世界存档 NBT / LevelDB、人工翻译编辑器等。

本项目对上游做的运行环境适配（均不改变汉化逻辑）：

- 把 JSON5 从 CDN 改成本地 `vendor/json5.min.js`，去掉访问计数与赞助图联网请求，保证离线可用；
- 增加 `loader.js`：按上游顺序并发取回并重试脚本（躲开 GitHub Pages 偶发 503），内置安卓 `AndroidBridge.saveBinary` / iframe 父页转发 / 浏览器 `<a download>` 下载适配；
- 增加 `override.css`：隐藏推广/计数元素，适配 iframe 与手机窄屏；
- `app.js` 的 `downloadBlob` 增加 `window.__mctSave` 分支，接入上面的下载适配。

上游更新时，直接用它覆盖 `assets/i18n/`，再把上述四处适配重新打上即可。不要把上游代码说成本项目自研。

## 回归测试

```bash
cd tests
npm install
npx playwright install chromium
npm test
```

覆盖 12 种视口、连续打开与旋转、弹窗边界和 viewport / WebView 静态规则。每个修过的布局问题都应补一条用例，详见 `tests/README.md`。

## 许可

MIT，见 `LICENSE`。第三方组件与署名见 `THIRD_PARTY_NOTICES.md`。

注意：仓库不包含正式签名密钥。发布版签名请使用你自己的 keystore，并妥善保管。
