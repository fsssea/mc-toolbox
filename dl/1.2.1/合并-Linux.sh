#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.1.tar.gz.part00 MC-Toolbox-Linux-1.2.1.tar.gz.part01 > MC-Toolbox-Linux-1.2.1.tar.gz
sha256sum MC-Toolbox-Linux-1.2.1.tar.gz
echo "正确值：1f8e4d5cc6a9ac93c7ee56e65f6d97d88760453ce69be48f6cfb5f954e827c5e"
