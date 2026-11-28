#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.4.tar.gz.part00 MC-Toolbox-Linux-1.2.4.tar.gz.part01 > MC-Toolbox-Linux-1.2.4.tar.gz
sha256sum MC-Toolbox-Linux-1.2.4.tar.gz
echo "正确值：24ba45a2c676649f4149fc567130144f0df341a6619d1bb98120c748ef8d1241"
