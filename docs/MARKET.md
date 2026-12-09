# 市场（`market/`）

市场是 1.2.9.4 r5 加的联网功能：前端从 `market/catalog.json` 取当前上架清单，
清单里的包全部免费、直接下载。所有版本读的是同一份目录，内容不会因版本而不同；
能不能装由条目声明的 `minApp` / `maxApp` 决定。

```
market/
├─ catalog.json                 清单（唯一入口）
├─ packages/                    包本体，文件名与清单里的 file 对应
│  ├─ com.mctoolbox.text-replace-1.0.0.mctoolbox
│  ├─ com.example.dual-1.0.0.mctoolbox
│  ├─ update-log-33.zip
│  ├─ vanilla-names-1907x33.csv
│  ├─ dialect-pitch-chart.png
│  └─ screenshots-1294.zip
└─ covers/                      封面与详情截图，一律 PNG
```

## 清单格式

```json
{
  "schemaVersion": 1,
  "app": "1.2.9.4",
  "updated": "2026-12-09",
  "ratingNote": "rating.avg 为编辑推荐分 …",
  "items": [
    {
      "id": "com.mctoolbox.text-replace",
      "kind": "extension",
      "name": { "zh_CN": "文本批量替换", "en_US": "Text Batch Replace", "…": "…" },
      "desc": { "zh_CN": "…", "en_US": "…", "…": "…" },
      "author": "MC工具箱",
      "version": "1.0.0",
      "license": "MIT",
      "minApp": "1.2.9.0",
      "maxApp": null,
      "file": "packages/com.mctoolbox.text-replace-1.0.0.mctoolbox",
      "size": 7070,
      "sha256": "9d983bff…",
      "cover": "covers/text-replace.png",
      "shots": ["covers/text-replace-shot1.png"],
      "rating": { "avg": 4.7, "count": 0, "source": "editor" },
      "downloads": 0,
      "added": "2026-12-09"
    }
  ]
}
```

字段要点：

| 字段 | 说明 |
| --- | --- |
| `id` | 唯一，建议反向域名。本机评分按这个 id 存 |
| `kind` | `extension`（`.mctoolbox`）/ `data`（csv、zip 等）/ `asset`（图片） |
| `minApp` / `maxApp` | 客户端版本低于 `minApp` 不显示；`maxApp` 有值时高于它的也隐藏 |
| `file` | 相对 `catalog.json` 的路径，客户端会跟着命中的源解析 |
| `size` / `sha256` | 下载前展示体积，下载后核对；两者必须与真实文件一致 |
| `cover` / `shots` | PNG，1050×600 左右的 16:9 或不限；不用代码画图 |
| `rating` | `avg` 是编辑推荐分（5 分制），新上架时 `count` 为 0；用户评分只在本机 |
| `downloads` | 上架时的初始值，客户端本机点击会另存本地计数 |

## 上架一个新包

1. 把文件放进 `packages/`，文件名带 id 与版本，例如 `com.example.foo-1.0.0.mctoolbox`。
2. 截图或设计封面，存成 `covers/<id>.png`。
3. 在 `catalog.json` 的 `items` 里加一条，`size` 用 `stat` 取字节数，`sha256` 用
   `sha256sum` 取。
4. 改 `updated`。
5. 提交并推送 `main`（市场由 jsDelivr / 主站 / 镜像站 / raw 多源读取，见下）。

## 客户端行为

- 入口在顶栏「市场」，全屏弹层，桌面与手机同一套排版。
- 载入时按顺序试四个源，第一个成功即停止，并把成功的源记到
  `localStorage['mctMktSrcV1']`，下次先试它：

  1. `https://cdn.jsdelivr.net/gh/fsssea/mc-toolbox@main/market/catalog.json`
  2. `https://mctoolbox.pages.dev/market/catalog.json`
  3. `https://fsssea.github.io/mc-toolbox/market/catalog.json`
  4. `https://raw.githubusercontent.com/fsssea/mc-toolbox/main/market/catalog.json`

- 超时 8 秒；失败原因分 8 类，逐条给真实错误而不是空白：

  | 分类 | 展示的后缀 |
  | --- | --- |
  | 无网络 | `net::ERR_INTERNET_DISCONNECTED` |
  | 超时 | `8s · net::ERR_TIMED_OUT` |
  | 域名解析失败 | `net::ERR_NAME_NOT_RESOLVED` |
  | 无法连接服务器 | `net::ERR_CONNECTION_FAILED` |
  | 服务器返回错误 | `HTTP 404` 等真实状态码 |
  | 返回内容无法解析 | `JSON.parse failed` |
  | 市场暂无内容 | `items.length = 0` |
  | 无兼容条目 | `minApp > 1.2.9.4` |

- 评分：`avg` 为编辑推荐分时按 3 个等权样本计；本机打分另存
  `localStorage['mctMktRateV1']`，只算自己那一票，并影响推荐序。
  推荐序 = 评分立方 × 下载量微调 × 本机偏好微调 × ±5% 抖动，另可切
  「按评分」「最新」两种排序。
- 界面文案 33 种语言，阿拉伯语 / 希伯来语自动 RTL；条目名称与描述缺失该语言时回退英文。

## 已知限制

- jsDelivr 对 `@main` 有缓存（通常 12 小时内），改了 `catalog.json` 不会立刻全网生效；
  需要立刻看到新内容时，把源换成主站或 raw。
- GitHub Pages 镜像（`fsssea.github.io`）在本版发布时仍停在 r4，因此排在第 3 位；
  它恢复后无需改代码。
- 条目只有 5 种语言的名称与描述（zh_CN / zh_TW / en_US / ja_JP / ko_KR），其余语言回退英文。