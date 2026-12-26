# 公共服务器名录（`registry/servers.json`）

MC工具箱 1.3.0 起，建服务器时会先拉这份名录，**名字全局唯一**：别人已经占了，你这边保存直接失败。

## 结构

```json
{
  "schemaVersion": 1,
  "app": "1.3.0",
  "updated": "2026-12-26",
  "note": "说明文字，客户端不读",
  "servers": [
    {
      "name": "沙漠服",
      "host": "play.example.com",
      "port": 19150,
      "gamemode": "survival",
      "owner": "u5f3k2a1",
      "at": "2026-12-26"
    }
  ]
}
```

| 字段 | 说明 |
|---|---|
| `name` | 服务器名，查重时忽略大小写、全半角空格和首尾空白 |
| `host` / `port` | 客户端「复制地址」和 `external_servers.txt` 用的地址 |
| `owner` | 注册设备的匿名 id（工具里生成），同一个 owner 可以改自己那条 |
| `at` | 注册日期 |

## 怎么加一条

1. 工具里建好服务器 → 列表页点「注册」→ 生成 `xxx-注册申请.json`。
2. 把这份 JSON 的对象贴进 `servers` 数组，按名字排序，改 `updated`。
3. 提交推送 `main`，清一下 jsDelivr 缓存：

```bash
curl -s "https://purge.jsdelivr.net/gh/fsssea/mc-toolbox@main/registry/servers.json"
```

客户端按 jsDelivr → pages.dev → github.io → raw 的顺序读，第一个成功的就用。

## 说明

- 名录只做**名字占用**登记，不代表服务器在线；地址填错、机器没开，客户端也进不去。
- 客户端离线时不做跨用户查重，只做本机查重（本机所有档案里名字也不能重复）。
