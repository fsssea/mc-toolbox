@echo off
cd /d "%~dp0"
echo 正在合并 Windows 安装包...
copy /b "MC-Toolbox-Windows-1.2.5.zip.part00"+"MC-Toolbox-Windows-1.2.5.zip.part01" "MC-Toolbox-Windows-1.2.5.zip"
if errorlevel 1 goto fail
echo.
echo 合并完成，正在校验 SHA-256...
certutil -hashfile "MC-Toolbox-Windows-1.2.5.zip" SHA256
echo.
echo 正确值应为 3ea9bc6c2c32418c00613617ba13eec5251cd6698cac37622616a61c325b23ac
pause
exit /b 0
:fail
echo 合并失败，请确认两个分卷都在本目录。
pause
exit /b 1
