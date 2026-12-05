#!/bin/sh
set -e
cd "$(dirname "$0")"
cat "分卷/MC-Toolbox-Linux-1.2.9.2.deb.part00" "分卷/MC-Toolbox-Linux-1.2.9.2.deb.part01" > MC-Toolbox-Linux-1.2.9.2.deb
sha256sum MC-Toolbox-Linux-1.2.9.2.deb
echo "正确值：30be57a02def22b25590505e833acc1ffc3249be72e440bac0c525da5603c8a2"
