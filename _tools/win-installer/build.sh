#!/usr/bin/env bash
# 打 Windows 安装程序（setup.exe）
# 为什么要有这个：zip 版要用户自己解压、自己建快捷方式，属于"额外操作"；
# 这里用 NSIS 做一个双击就能装、装完桌面和开始菜单就有图标的安装程序。
#
# 依赖：makensis（Ubuntu 上可 apt install nsis，或者像现在这样把 deb 解到本地目录用）
# 用法：bash _tools/win-installer/build.sh <Windows zip 路径> <输出 setup.exe 路径>
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ZIP="${1:?需要 Windows zip 的路径}"
OUT="${2:-$ROOT/发布包-1.3.0-beta23/MC-Toolbox-Windows-1.3.0-beta23-setup.exe}"
NSISDIR="${NSISDIR:-/tmp/nsisroot/usr/share/nsis}"
MAKENSIS="${MAKENSIS:-/tmp/nsisroot/usr/bin/makensis}"
WORK="$(mktemp -d)"

echo "==> 解压 $ZIP 到 $WORK"
unzip -q "$ZIP" -d "$WORK"
SRCDIR="$(find "$WORK" -maxdepth 1 -mindepth 1 -type d | head -1)"
mv "$SRCDIR" "$WORK/app"

cp "$ROOT/_tools/win-installer/setup.nsi" "$WORK/"
cp "$ROOT/_tools/win-installer/app.ico" "$WORK/"

cd "$WORK"
echo "==> 编译安装程序（LZMA solid，几分钟）"
NSISDIR="$NSISDIR" "$MAKENSIS" -V2 setup.nsi
mv MC-Toolbox-Windows-*-setup.exe "$OUT"

echo "==> 完成：$OUT"
ls -lh "$OUT"
cd /; rm -rf "$WORK"
