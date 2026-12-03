#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.5.tar.gz.part00 MC-Toolbox-Linux-1.2.5.tar.gz.part01 > MC-Toolbox-Linux-1.2.5.tar.gz
sha256sum MC-Toolbox-Linux-1.2.5.tar.gz
echo "正确值：ef314982e0bf02d2f7c79acb88bc10306cb179a319b927f3ad46a22146240be6"
