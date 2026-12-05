@echo off
cd /d "%~dp0"
echo 正在合并 Windows 安装包...
copy /b "分卷\MC-Toolbox-Windows-1.2.9.1.zip.part00"+"分卷\MC-Toolbox-Windows-1.2.9.1.zip.part01" "MC-Toolbox-Windows-1.2.9.1.zip"
if errorlevel 1 goto fail
echo.
echo 合并完成，正在校验 SHA-256...
certutil -hashfile "MC-Toolbox-Windows-1.2.9.1.zip" SHA256
echo.
echo 正确值应为 6b75f1a47e95a62f6663a6c03b363f7817c31d04a881048c4a1947653f7cb7ff
pause
exit /b 0
:fail
echo 合并失败，请确认 分卷 目录里的两个文件都在。
pause
exit /b 1
