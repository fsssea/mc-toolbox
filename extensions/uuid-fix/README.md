# UUID 冲突修复

两个包用了同一个 UUID，游戏里只会生效一个，另一个像没装。这个扩展把重复的换掉。

## 怎么做

- 包里所有 `manifest.json`（含子包）按路径顺序扫，同一个 UUID 第一个保留原位
- 之后重复的换成一个新的标准 UUID（版本位 4、变体位 8/9/a/b）
- 只改清单文本里对应的那一处，其它字段、缩进原样不动
- 导出为 `原名-UUID修复.zip`，原包不动

## 注意

- 只处理 `manifest.json` 里的 `header.uuid` 和 `modules[].uuid`
- 不是标准 UUID 格式的（比如自己编的短串）不碰，日志里会提一句

## 权限

`ui.tool`、`archive.read`、`archive.write`、`archive.export`。
