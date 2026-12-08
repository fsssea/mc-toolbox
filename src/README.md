# src/ 的定位

这里的 `*.js` 是 **1.2.4 及更早** 的前端模块源码（ES module，入口 `entry.js`，
打包成 `assets/assets_app.js`）。构建脚本不在本仓库，打包产物长期作为交付物直接提交。

从 1.2.5 起，前端改为直接维护 `assets/` 下的文件：`assets/assets_app.js`、`assets/js/*.js`、
`assets/style.css` 就是源码，改完即可运行，不再经过 `src/` → 打包 这一步。
所以本目录与 `assets/` 已经不同步，**不要把它当作当前源码**，也不要据此重新打包覆盖 `assets/`。

当前版本的前端源码位置：

| 内容 | 路径 |
| --- | --- |
| 主界面与逻辑 | `assets/assets_app.js`、`assets/style.css`、`assets/index.html` |
| 功能模块 | `assets/js/`（扩展运行时 `js/ext/`、朗读引擎 `js/tts/`、更新日志 `js/update-log*.js` 等） |
| 语言包 | `assets/lang/`（33 种界面语言 + `vanilla/` 原版译名） |
| 内嵌子应用 | `assets/tools/worldtext/`（文字索引，上游 MCBE-World-Editor）、`assets/tools/chunkedit/`、`assets/i18n/`（上游 tianji-turn-addon） |
| 更新日志全文 | `assets/update_log/` |

历史上的 `src/` 保留原样，只为追溯 1.2.4 之前的实现。
