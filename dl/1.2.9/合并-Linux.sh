#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.9.tar.gz.part00 MC-Toolbox-Linux-1.2.9.tar.gz.part01 > MC-Toolbox-Linux-1.2.9.tar.gz
sha256sum MC-Toolbox-Linux-1.2.9.tar.gz
echo "正确值：0bba106876ea0d84378767dbd99e6577872ec13022248bf34eaa75e7bc0443dc"
