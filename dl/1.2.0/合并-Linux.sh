#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.0.tar.gz.part00 MC-Toolbox-Linux-1.2.0.tar.gz.part01 > MC-Toolbox-Linux-1.2.0.tar.gz
sha256sum MC-Toolbox-Linux-1.2.0.tar.gz
echo "正确值：15beb4b343fdfedb77ee1d2c1f630f7b2c64ed54fc42c7c5f9d0de111f514114"
