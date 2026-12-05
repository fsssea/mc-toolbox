#!/bin/sh
cd "$(dirname "$0")"
cat 分卷/MC-Toolbox-Linux-1.2.9.3.tar.gz.part* > MC-Toolbox-Linux-1.2.9.3.tar.gz
cat 分卷/MC-Toolbox-Linux-1.2.9.3.deb.part* > MC-Toolbox-Linux-1.2.9.3.deb
cat 分卷/MC-Toolbox-Classic-1.2.9.3-android.apk.part* > MC-Toolbox-Classic-1.2.9.3-android.apk
echo "合并完成，请核对 SHA256SUMS.txt"
