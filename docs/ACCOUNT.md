# 账号系统（1.2.9.4r7）

五端（Android / Windows / Linux tar / Linux deb / Web）共用同一份前端与同一个服务端，
账号不是"每台设备各自生成一个号"，而是由服务器分配一次、五处通用。

## 规则

| 规则 | 怎么落地的 |
| --- | --- |
| 注册时生成唯一 ID | 服务端生成 `MCB-XXXX-XXXX`（10 位 Crockford Base32，50 bit），插入 `accounts.id` 主键；冲突自动重试 |
| 五端 ID 相同、不会两端口一样 | ID 存在 D1 里，五端都是同一个库、同一个主键；客户端只保存服务端发的那个值，界面不提供修改入口 |
| 注册不需要手机号和邮箱 | 注册只提交昵称；凭证是"ID + 恢复码"，恢复码注册时一次性显示 |
| 注册完必须起名字 | 第二阶段接口强制要求昵称，没有昵称的记录状态是 `pending`，10 分钟后作废，不会占着 ID 变成"无名账号" |
| 名字五端唯一 | `accounts.name_key` 是 UNIQUE 索引。key 做 NFKC、去零宽、折叠空白、转小写，所以 `阿豆` / `阿豆 ` / `ＡＢＣ` / `abc` 都算同一个 |
| 生成 ID 必须联网 | 这一步只有服务端能做。`navigator.onLine === false` 时客户端直接拒绝，不发请求；服务端不可达时给出真实原因，不进第二步 |
| 注册完成后可离线 | 注册结果写 `localStorage['mctAccV1']`，之后朗读、市场、编辑功能都不依赖网络 |

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/account/new` | 生成占位 ID，返回 `{id, ticket, ttl}`；`ticket` 10 分钟有效 |
| POST | `/api/account/name` | `{id, ticket, name}` → 完成注册，返回 `{id, name, code}`（`code` 是恢复码，只显示这一次） |
| POST | `/api/account/bind` | `{id, code}` → 在另一台设备上取回同一个账号 |
| GET | `/api/account/check?name=` | 昵称是否可用（输入时实时提示，不占号） |
| GET | `/api/account` | 健康检查，返回 `{service, version}` |

错误码：`not_configured` `rate_limited` `no_pending` `ticket_expired` `ticket_mismatch`
`name_taken` `name_short` `name_long` `name_invalid` `name_reserved` `no_account` `bad_code`。

## 数据表

见 `sql/accounts.sql`。三张表：`accounts`（唯一约束在这）、`pending`（占位）、`rate`（限流）。
建库与绑定：

```bash
npx wrangler d1 create mctoolbox-accounts
npx wrangler d1 execute mctoolbox-accounts --remote --file=sql/accounts.sql
# 把输出的 uuid 填进 wrangler.toml 的 [[d1_databases]] 段，取消注释
```

## 客户端行为

- 顶栏新增账号按钮：未注册显示「注册账号」，已注册显示 ID 尾号。
- 未注册且离线：按钮仍可点，但点「生成 ID」立刻提示「没有联网，注册需要联网」，不会产生半个账号。
- 昵称输入框 450 ms 防抖调 `check`；占用、过短、过长、含 `< > / \`、命中保留词都会就地提示并禁用提交。
- 已注册：显示 ID / 昵称 / 恢复码，可一键复制；换设备选「我已有 ID」填 ID + 恢复码即可接回。
- 「解除本机账号」只清本地缓存，不删服务端记录（避免误删导致昵称永久占用）。

## 五端一致与市场的配合

市场清单本身对所有版本是同一份，但会按 `minApp` / `maxApp` 过滤。
为了能核对"两台设备显示的内容是否真的一样"，市场标题栏现在多了一串目录指纹，例如：

```
6 / 6 · Updated 2026-12-09 · #5077C4FC
```

指纹算法：把显示条目的 `id@version#sha256` 排序后拼串取 FNV-1a 32，8 位十六进制。
**同版本 + 同一份清单 → 五端指纹必然相同；指纹不同就说明两端的版本或清单不一致。**

## 已知取舍

- 恢复码丢失且本地缓存被清，账号就找不回来——没有邮箱和手机号，没有第二条找回路径。建议用户首次注册后截图或复制保存。
- ID 由服务端分配，服务端不可达时无法注册（这是需求要求的行为，不是 bug）。
- 昵称黑名单是关键词级别的（官方、admin、mctoolbox 等），不做语义审核。
## 身份与官方团队

`accounts.role` 标示账号身份，默认空字符串，`founder` 表示创始人。该列只能由维护者直接改库，
客户端无法写入。

- `GET /api/account/team` → `{"ok":true,"list":[{"id":"MCB-XXXXXXXXXX","name":"昵称","role":"founder"}]}`
  只暴露 ID、昵称、身份，不含恢复码与任何哈希。
- `POST /api/account/bind` 的返回体新增 `role` 字段，客户端据此渲染徽章；本地若缺 `role`，
  启动后会静默调一次 bind 补齐（需要联网，失败不影响离线使用）。

标注 / 撤销：

```sql
UPDATE accounts SET role='founder' WHERE id='MCB-XXXXXXXXXX';
UPDATE accounts SET role=''        WHERE id='MCB-XXXXXXXXXX';
```
