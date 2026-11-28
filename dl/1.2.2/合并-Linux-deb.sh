#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.2.deb.part00 MC-Toolbox-Linux-1.2.2.deb.part01 > MC-Toolbox-Linux-1.2.2.deb
sha256sum MC-Toolbox-Linux-1.2.2.deb
echo "正确值：ec5c629694ae8b9eb0c3112702e42a00551330cace7192b0ae6364ea7319f0d6"
