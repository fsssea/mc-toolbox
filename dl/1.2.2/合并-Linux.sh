#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.2.tar.gz.part00 MC-Toolbox-Linux-1.2.2.tar.gz.part01 > MC-Toolbox-Linux-1.2.2.tar.gz
sha256sum MC-Toolbox-Linux-1.2.2.tar.gz
echo "正确值：07057553f351e22402a8731b7a84274989b7c7f0464918cb57eeae2a3e7e0d9c"
