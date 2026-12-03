#!/bin/sh
set -e
cd "$(dirname "$0")"
cat MC-Toolbox-Linux-1.2.5.deb.part00 MC-Toolbox-Linux-1.2.5.deb.part01 > MC-Toolbox-Linux-1.2.5.deb
sha256sum MC-Toolbox-Linux-1.2.5.deb
echo "正确值：c6439c9521c98ca9aa7a2b8cd7842ee9b96bdbe06183690a6ddd540c58238327"
