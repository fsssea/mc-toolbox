#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.4.deb.part00 MC-Toolbox-Linux-1.2.4.deb.part01 > MC-Toolbox-Linux-1.2.4.deb
sha256sum MC-Toolbox-Linux-1.2.4.deb
echo "正确值：a30dc04447524d16a1c9f380acfb1720f2c11b7128429a631e5702a7a0d744ca"
