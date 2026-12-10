-- MC工具箱 账号表（Cloudflare D1 / SQLite）
-- 用法：npx wrangler d1 execute mctoolbox-accounts --remote --file=sql/accounts.sql
--
-- 唯一性不靠代码判断，靠下面两个约束在数据库层兜住：
--   accounts.id        PRIMARY KEY   → 五端不可能拿到同一个 ID 同时属于两个人
--   accounts.name_key  UNIQUE        → 同名（含大小写、全角、零宽字符变体）只能存在一条

CREATE TABLE IF NOT EXISTS accounts (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  name_key    TEXT NOT NULL UNIQUE,
  code_hash   TEXT NOT NULL,
  platform    TEXT,
  created_at  INTEGER NOT NULL
);

-- 生成了 ID 但还没起昵称的占位记录，10 分钟后作废
CREATE TABLE IF NOT EXISTS pending (
  id          TEXT PRIMARY KEY,
  ticket      TEXT NOT NULL,
  platform    TEXT,
  created_at  INTEGER NOT NULL
);

-- 按 IP 的注册限流（每小时 12 个 ID）
CREATE TABLE IF NOT EXISTS rate (
  k  TEXT PRIMARY KEY,
  n  INTEGER NOT NULL,
  t  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pending_created ON pending(created_at);
