#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.1.deb.part00 MC-Toolbox-Linux-1.2.1.deb.part01 > MC-Toolbox-Linux-1.2.1.deb
sha256sum MC-Toolbox-Linux-1.2.1.deb
echo "正确值：2c9115c67d630f3559aec9b1484d2801d1876e33e414094ed889ee969aab8d0a"
