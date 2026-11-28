#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.0.deb.part00 MC-Toolbox-Linux-1.2.0.deb.part01 > MC-Toolbox-Linux-1.2.0.deb
sha256sum MC-Toolbox-Linux-1.2.0.deb
echo "正确值：36b2b122424aeae48b4fac91a492353c4269e797b74aca7aa433257bbb7b9d61"
