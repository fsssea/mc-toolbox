#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.8.deb.part00 MC-Toolbox-Linux-1.2.8.deb.part01 > MC-Toolbox-Linux-1.2.8.deb
sha256sum MC-Toolbox-Linux-1.2.8.deb
echo "正确值：af7f1ae8023949e246043ab3fac1236f3cbc937a06fbc305d237ba57ab715ae3"
