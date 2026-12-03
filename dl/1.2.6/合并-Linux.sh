#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.6.tar.gz.part00 MC-Toolbox-Linux-1.2.6.tar.gz.part01 > MC-Toolbox-Linux-1.2.6.tar.gz
sha256sum MC-Toolbox-Linux-1.2.6.tar.gz
echo "正确值：79aa2b7bfe475c3944f0692b7fd0152665a10b260a4d9e6c3f1254d1b93cc7c2"
