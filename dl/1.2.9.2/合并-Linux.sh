#!/bin/sh
set -e
cd "$(dirname "$0")"
cat "分卷/MC-Toolbox-Linux-1.2.9.2.tar.gz.part0" "分卷/MC-Toolbox-Linux-1.2.9.2.tar.gz.part1" > MC-Toolbox-Linux-1.2.9.2.tar.gz
sha256sum MC-Toolbox-Linux-1.2.9.2.tar.gz
echo "正确值：bc96133a4a6ebf8e312242651cc67da51eb1cbe15d4f7e81011134c0ed08aa53"
