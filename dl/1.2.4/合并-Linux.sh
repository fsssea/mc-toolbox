#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.4.tar.gz.part00 MC-Toolbox-Linux-1.2.4.tar.gz.part01 > MC-Toolbox-Linux-1.2.4.tar.gz
sha256sum MC-Toolbox-Linux-1.2.4.tar.gz
echo "正确值：e194340b9c085c902056d74cb96b69d81cff5a338a1adb2c48d618c6364f1b16"
