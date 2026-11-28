# 文本批量替换（示例扩展）

MC工具箱经典版 1.2.0 起的扩展示例：给软件加一个「文本批量替换」工具，不用改软件源码。

## 能做什么

- 选一个包（.mcpack / .mcaddon / .mcworld / .zip 等），按后缀筛选文本文件
- 字面量查找替换（不按 Lua 模式解释，`%`、`(` 等都是普通字符）
- 改完在软件里导出为新 zip，原包不动

## 权限

| 权限 | 用途 |
|---|---|
| `ui.tool` | 注册「文本批量替换」「关于这个扩展」两个工具 |
| `ui.dialog` | 弹出查找/替换表单 |
| `archive.read` | 读取你交给扩展的包 |
| `archive.write` | 修改包内文件 |
| `archive.export` | 把结果交回软件保存 |

没有 `io` / `os` / `require`：扩展读不到系统目录，也起不了进程。

## 文件

| 文件 | 说明 |
|---|---|
| `mctoolbox.json` | 清单（必需） |
| `main.lua` | 入口脚本（必需） |
| `checksums.json` | 各文件 SHA-256，导入时校验（推荐） |
| `README.md` / `LICENSE` | 说明与许可（推荐） |

## 自己改

1. 改 `main.lua` 里的 `run` 逻辑或表单字段；
2. 改 `mctoolbox.json` 里的 `version`（例如 1.0.1）；
3. 重新生成包：

```bash
python3 extensions/build.py text-replace
```

产物在 `extensions/dist/`，安装包可以直接改名 `.zip` 查看里面的文件。

## 许可

MIT，见 `LICENSE`。
