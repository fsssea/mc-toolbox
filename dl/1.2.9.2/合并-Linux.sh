#!/bin/sh
set -e
cd "$(dirname "$0")"
cat "分卷/MC-Toolbox-Linux-1.2.9.2.tar.gz.part00" "分卷/MC-Toolbox-Linux-1.2.9.2.tar.gz.part01" > MC-Toolbox-Linux-1.2.9.2.tar.gz
sha256sum MC-Toolbox-Linux-1.2.9.2.tar.gz
echo "正确值：c7297160435ca775152a02d68c429bd9c4d3e2b4f464cc553b7a0a3fd00dc444"
