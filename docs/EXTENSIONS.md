# .mctoolbox 扩展规范（经典版 1.2.0）

经典版从 **1.2.0** 起支持扩展：不用改软件源码，导入 `.mctoolbox` 文件就能在软件里启用 Lua 扩展，给界面加工具、处理你交给它的包。

## 一、它是什么

- `.mctoolbox` **就是 ZIP 改了后缀**，可以直接把 `.zip` 改成 `.mctoolbox`，也可以反过来解压查看。
- 只有同时具备 **清单文件 `mctoolbox.json`** 和 **入口脚本** 的包才会被识别；缺一个都会拒绝导入并说明原因。
- 扩展运行在 **受限 Lua 沙箱**：没有 `io` / `os` / `require` / `dofile` / `loadfile`，读不到系统文件、起不了外部程序、没有网络接口。
- 扩展能改的只有「软件里的内容」：扩展注册的工具、对话框、文案、自己的设置，以及**你主动交给它的包**（内存里的虚拟存档）。

## 二、包结构

```
文本批量替换-1.0.0.mctoolbox   ← ZIP，改后缀
├── mctoolbox.json     必需  清单
├── main.lua           必需  入口脚本（清单 entry 指向它）
├── checksums.json     推荐  各文件 SHA-256，导入时校验
├── README.md          推荐  用途与用法
├── LICENSE            推荐  许可
├── icon.png           可选  扩展图标（png / jpg / webp，≤96 KB）
└── scripts/…          可选  其他 Lua 模块（扩展自己 load 字符串，不支持 require）
```

ZIP 要求：

| 项 | 要求 |
|---|---|
| 压缩包大小 | ≤ 8 MB |
| 解压后总大小 | ≤ 256 MB |
| 条目数 | ≤ 20000 |
| 单文件 | ≤ 64 MB |
| 路径 | 相对路径，禁止 `..`、反斜杠、盘符、开头 `/`、空字节 |
| 加密条目 | 不支持 |

## 三、清单 `mctoolbox.json`

```json
{
  "schemaVersion": 1,
  "id": "com.example.hello",
  "name": "示例扩展",
  "version": "1.0.0",
  "author": "你的名字",
  "description": "一句话说明这个扩展做什么，最长 512 字。",
  "entry": "main.lua",
  "icon": "icon.png",
  "permissions": ["ui.tool", "ui.dialog", "archive.read", "archive.write", "archive.export"],
  "minAppVersion": "1.2.0",
  "homepage": "https://example.com/hello",
  "license": "MIT"
}
```

| 字段 | 必填 | 规则 |
|---|---|---|
| `schemaVersion` | 是 | 固定 `1` |
| `id` | 是 | 小写点分标识，如 `com.example.hello`，≥2 段，总长 ≤64 |
| `name` | 是 | 1–32 字 |
| `version` | 是 | `x.y.z`（可带 `-beta.1` 后缀）；更新扩展要递增 |
| `author` | 是 | 1–64 字 |
| `description` | 是 | 1–512 字 |
| `entry` | 是 | 相对路径，必须存在，且以 `.lua` 结尾 |
| `icon` | 否 | png / jpg / webp，文件必须存在，≤96 KB |
| `permissions` | 否 | 权限数组，只允许下表列出的值；不写=无权限 |
| `minAppVersion` | 否 | `x.y.z`；高于当前版本会拒绝导入 |
| `homepage` | 否 | `http://` 或 `https://`，只在详情里显示，不会自动打开 |
| `license` | 否 | 许可名称，≤64 字 |

清单校验不通过时，导入会直接列出所有错误，不会「部分安装」。

### 完整性校验 `checksums.json`

```json
{
  "algo": "sha256",
  "files": {
    "main.lua": "十六进制 sha256",
    "README.md": "…"
  }
}
```

- 只支持 sha256；可省略 `algo`（默认 sha256）。
- 列出的文件必须存在且哈希一致，否则拒绝导入。
- 没有 `checksums.json` 仍可导入，但详情里会标注「未做完整性校验」。
- 示例目录的 `extensions/build.py` 会自动生成这份文件。

## 四、权限

| 权限 | 作用 | 对应 API |
|---|---|---|
| `ui.tool` | 注册扩展工具按钮 | `mc.ui.registerTool` |
| `ui.dialog` | 弹出表单 / 确认框 | `mc.ui.dialog`、`mc.ui.confirm` |
| `i18n` | 注册扩展界面文案 | `mc.i18n.add` |
| `storage` | 保存扩展自己的设置 | `mc.store.*` |
| `archive.read` | 读取用户交给扩展的包 | `mc.archive.open`、`h.read*`、`h.list`、`h.manifest` |
| `archive.write` | 修改用户交给扩展的包 | `h.write`、`h.writeBase64`、`h.remove` |
| `archive.export` | 把结果交回软件保存 | `h.export` |
| `net.http` | 访问扩展声明过的外部 HTTPS 接口 | `mc.http.*`（必须同时声明 `allowHosts`） |

没有声明的权限，调用对应 API 会直接报错：

```
权限不足：扩展需要在 mctoolbox.json 的 permissions 里声明 "archive.write"
```

`mc.log` / `mc.toast` / `print` / `mc.version` 不需要权限。

## 五、Lua 环境

- 引擎：fengari（Lua 5.3 的纯 JS 实现，MIT）。
- 已开库：`base`、`string`、`table`、`math`、`utf8`、`coroutine`。
- 已移除：`io`、`os`、`package`、`require`、`module`、`debug`、`dofile`、`loadfile`、`loadstring`。
- `print` 被接到扩展日志面板（不会写到控制台）。
- 每次调用（加载、工具运行、对话框回调）限时 **5 秒**，超时中断并提示，不会卡死界面。
- 没有 `os.time`；需要时间戳可在 JS 侧能力里后续补充，目前扩展不依赖时间。

## 六、`mc` API

### 基础

| 调用 | 说明 |
|---|---|
| `mc.version()` | 返回软件版本，如 `1.2.0` |
| `mc.log(...)` | 写扩展日志（面板可见，最多保留 120 行） |
| `mc.toast(text)` | 弹一条轻提示 |
| `print(...)` | 同 `mc.log` |

### `mc.json`

| 调用 | 说明 |
|---|---|
| `mc.json.encode(v)` | Lua 表/值 → JSON 字符串 |
| `mc.json.decode(s)` | JSON 字符串 → Lua 表 |

### `mc.i18n`（需 `i18n`）

```lua
mc.i18n.add({ hello = "你好" }, { hello = "Hello" })
mc.t("hello", "默认文案")   -- 按当前界面语言取值
```

### `mc.store`（需 `storage`）

只写软件自己的存储（localStorage），按扩展 `id` 隔离，单扩展总量 ≤512 KB。

| 调用 | 说明 |
|---|---|
| `mc.store.set(key, value)` | value 是字符串；表会自动 JSON 化 |
| `mc.store.get(key)` | 不存在返回 `nil` |
| `mc.store.remove(key)` | |
| `mc.store.keys()` | 返回键名数组 |

### `mc.ui`

```lua
mc.ui.registerTool({
  id = "text-replace",          -- 2–32 位小写字母/数字/下划线
  title = "文本批量替换",
  desc = "在包内文本文件里查找并替换",
  run = function() … end
})
```

`mc.ui.dialog`（需 `ui.dialog`）：

```lua
mc.ui.dialog({
  title = "标题",
  text = "说明",
  fields = {
    { key = "find", label = "查找", type = "string", default = "" },
    { key = "count", label = "次数", type = "number", default = 1 },
    { key = "mode", label = "模式", type = "select", options = { "全部", "仅第一处" } },
    { key = "dry", label = "只预览", type = "checkbox" }
  },
  submit = function(values)
    -- values.find / values.count / values.mode / values.dry
  end
})
```

`mc.ui.confirm`：

```lua
mc.ui.confirm({ title = "确认", text = "会覆盖原文件，继续？", callback = function(ok) … end })
```

对话框是异步的：`submit` / `callback` 在用户点确定后由宿主回调，回调里同样受 5 秒限制。

### `mc.archive`（需 `archive.read`）

```lua
mc.archive.open({
  accept = ".mcpack,.mcaddon,.mcworld,.zip",
  title = "选择一个包",
  callback = function(h)
    print(h.name(), h.type(), h.count())
    local list = h.list()                 -- {{path=…, size=…}, …}
    local data = h.read("manifest.json")  -- 原始字节（Lua 字符串）
    if h.exists("texts/zh_CN.lang") then
      h.write("texts/zh_CN.lang", "pack.name=新名字\n")   -- 需 archive.write
    end
    h.export("改好的包.zip")              -- 需 archive.export
  end
})
```

存档句柄 `h`：

| 调用 | 权限 | 说明 |
|---|---|---|
| `h.name()` / `h.type()` / `h.count()` / `h.size()` | 无 | 文件名、类型（mcpack/mcaddon/…）、条目数、总字节 |
| `h.list()` | read | `{ {path=, size=}, … }` |
| `h.exists(path)` | read | 布尔 |
| `h.read(path)` | read | 原始字节（Lua 字符串，可直接交给 `string` 库） |
| `h.readBase64(path)` | read | Base64 字符串（适合二进制预览） |
| `h.write(path, data)` | write | 覆盖/新增；`data` 为 Lua 字符串 |
| `h.writeBase64(path, b64)` | write | 同上，二进制用 |
| `h.remove(path)` | write | 删除条目 |
| `h.manifest()` | read | 若包内有 `manifest.json`，解析成 Lua 表；否则 `nil` |
| `h.export(name)` | export | 打包并交给软件保存（安卓写 `下载/MCBE解析/`，桌面弹另存为，网页直接下载）；**异步**，调用后立即返回 `true`，完成会提示 |
| `h.close()` | 无 | 释放当前包的引用 |

路径规则与扩展包相同：禁止 `..`、反斜杠、盘符、开头 `/`。

### `mc.http`（需 `net.http`）

网络默认关闭。要用外部接口，清单里必须同时写权限和域名白名单：

```json
{
  "permissions": ["net.http"],
  "allowHosts": ["api.deepseek.com", "api-free.deepl.com"],
  "apiKeys": [
    {
      "name": "DEEPSEEK_KEY",
      "host": "api.deepseek.com",
      "label": "DeepSeek API Key",
      "url": "https://platform.deepseek.com/api_keys"
    }
  ]
}
```

```lua
mc.http.request({
  url = "https://api.deepseek.com/chat/completions",
  method = "POST",
  headers = { ["Content-Type"] = "application/json" },  -- Authorization 由宿主自动注入
  body = mc.json.encode({ model = "deepseek-chat", messages = { { role = "user", content = "你好" } } }),
  timeout = 20000
}, function(res)
  if res.ok then
    print(res.status, res.json.choices[1].message.content)
  else
    print("失败：" .. res.error)
  end
end)
```

**收费接口一律必须让用户自己填 Key**，扩展包内不得内置任何 Key，也不得引导用户去“共享 Key / 白嫖接口”：

- 只要清单里用 `apiKeys` 绑定了某个 host，向该 host 发请求时宿主会检查本机是否存有对应 Key；**没填直接拒绝**，返回 `该接口需要 API Key（xxx），请先在扩展详情里填写`，不会发出请求。
- Key 由用户在扩展中心「详情」里输入，只写在本机 `localStorage`（键名 `mctbox.key.<扩展id>.<Key名>`），不进扩展包、不上传、不跟随工作区同步。
- 默认以 `Authorization: Bearer <key>` 注入，可用 `header` / `prefix` 改成别的方案，例如 Azure 的 `api-key` 头：

```json
{ "name": "AZURE_KEY", "host": "myres.openai.azure.com", "header": "api-key", "prefix": "" }
```

- Lua 侧也能显式读：`mc.keys.get("DEEPSEEK_KEY")`（没有则 `nil`）、`mc.keys.has("DEEPSEEK_KEY")`（布尔）。同一 host 有多个 Key 时可自行切换逻辑。
- `apiKeys` 名称规则 `^[A-Z][A-Z0-9_]*$`，最多 8 个，不能重复；绑定的 host 必须已出现在 `allowHosts` 里，且必须声明 `net.http`。
- 免费额度接口（如部分翻译 / 公开数据 API）如果确实无需 Key，就不要写 `apiKeys`，但仍要走 `allowHosts` 白名单。

简写：

```lua
mc.http.get("https://api.example.com/translate?q=hello", function(res) print(res.body) end)
mc.http.post("https://api.example.com/echo", "ping", function(res) print(res.body) end)
```

| 字段 | 说明 |
|---|---|
| `res.ok` | HTTP 状态是否 2xx |
| `res.status` / `res.statusText` | 状态码 / 状态文本 |
| `res.body` | 响应正文（字符串） |
| `res.json` | 正文能解析成 JSON 时给表，否则 `nil` |
| `res.headers` | 响应头表（键全小写） |
| `res.url` | 最终地址（跟随重定向后） |
| `res.ms` | 耗时（毫秒） |
| `res.error` | 失败原因（`ok=false` 时） |

硬限制：只允许 `https://`；域名必须在 `allowHosts`（最多 20 个，支持 `*.example.com` 子域通配）；重定向到未声明域名直接失败；单次超时默认 10 秒、上限 15 秒；响应正文上限 1 MB；异步回调，回调里同样受 5 秒 Lua 上限。

## 七、界面

- 首页「选择文件」的列表里选到 `.mctoolbox` 时，会自动转给扩展中心导入，不当作普通包解析。
- 右上角「扩展」按钮打开**扩展中心**：
  - 导入 / 覆盖安装 `.mctoolbox`
  - 启用 / 停用、详情（清单、权限、体积、完整性）、卸载
  - 已启用扩展注册的工具按钮
  - 运行日志（最近 40 行可见）
- 扩展数据保存在浏览器/WebView 的 IndexedDB（库名 `mctbox-ext-v1`），设置保存在 localStorage（前缀 `mctbox.kv.<id>.`）。
- 卸载扩展会一并清除它的设置。

## 八、打包与更新

```bash
python3 extensions/build.py text-replace
```

脚本会读清单、算每个文件的 SHA-256、写 `checksums.json`，再打成 `.mctoolbox` 输出到 `extensions/dist/`。

更新扩展：

1. 改 `mctoolbox.json` 的 `version`（如 1.0.1）；
2. 重新打包；
3. 用同一 `id` 再导入，会提示「覆盖安装并启用」，设置与启用状态保留。

## 九、安全边界

**能做**

- 给软件加工具按钮、表单、文案
- 读写、导出用户当场选择交给扩展的包
- 保存扩展自己的小配置

**不能做**

- 读写系统任意路径（没有 `io` / `os`）
- 起外部程序；访问网络只能走 `net.http` + `allowHosts` 白名单，不能任意联网
- 绕过权限声明：每个受控 API 调用前都会检查清单里的 `permissions`
- 长时间占用界面：单次调用 5 秒上限

## 十、已知限制

- 扩展处理的是**自己打开的副本**：不能直接改主编辑器里当前打开的那个包（主程序状态不在扩展作用域内），需要在扩展工具里重新选包。
- 全量解压进内存，超大包（接近 256 MB）会占用较多内存。
- 扩展中心界面已支持简体中文 / 繁體中文 / English / 日本語 / 한국어 / Français / Deutsch，跟随软件语言切换；扩展自己 `mc.i18n.add` 的文案仍由扩展负责。
- 暂不支持扩展之间互相调用、定时任务、背景常驻进程。
