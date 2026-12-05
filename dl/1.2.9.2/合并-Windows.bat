@echo off
cd /d "%~dp0"
echo 正在合并 Windows 安装包...
copy /b "分卷\MC-Toolbox-Windows-1.2.9.2.zip.part0"+"分卷\MC-Toolbox-Windows-1.2.9.2.zip.part1" "MC-Toolbox-Windows-1.2.9.2.zip"
if errorlevel 1 goto fail
echo.
echo 合并完成，正在校验 SHA-256...
certutil -hashfile "MC-Toolbox-Windows-1.2.9.2.zip" SHA256
echo.
echo 正确值应为 ec77052278a8f8eaa67952225d904395aa3a2d9c11ab2cca1491dc6afc49c730
pause
exit /b 0
:fail
echo 合并失败，请确认 分卷 目录里的 part0 与 part1 都在。
pause
exit /b 1
