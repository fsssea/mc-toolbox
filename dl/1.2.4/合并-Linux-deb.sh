#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.4.deb.part00 MC-Toolbox-Linux-1.2.4.deb.part01 > MC-Toolbox-Linux-1.2.4.deb
sha256sum MC-Toolbox-Linux-1.2.4.deb
echo "正确值：e0b80c7dd56351846ff311de3264b5527f2d3fe970d2bdd63a4f1ca2c803d43c"
