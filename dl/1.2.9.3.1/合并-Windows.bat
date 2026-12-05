@echo off
cd /d %~dp0
copy /b "分卷\MC-Toolbox-Windows-1.2.9.3.1.zip.part0" + "分卷\MC-Toolbox-Windows-1.2.9.3.1.zip.part1" + "分卷\MC-Toolbox-Windows-1.2.9.3.1.zip.part2" "MC-Toolbox-Windows-1.2.9.3.1.zip"
echo 合并完成，请核对 SHA256SUMS.txt 里的 Windows 校验值。
pause
