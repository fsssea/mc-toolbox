@echo off
cd /d "%~dp0"
echo 正在合并 Windows 安装包...
copy /b "MC-Toolbox-Windows-1.2.9.zip.part00"+"MC-Toolbox-Windows-1.2.9.zip.part01" "MC-Toolbox-Windows-1.2.9.zip"
if errorlevel 1 goto fail
echo.
echo 合并完成，正在校验 SHA-256...
certutil -hashfile "MC-Toolbox-Windows-1.2.9.zip" SHA256
echo.
echo 正确值应为 a0a6ecc8c76d7fefa5ed4cb1d47d6306c18af5847359b330aa88d2014c9c61c2
pause
exit /b 0
:fail
echo 合并失败，请确认两个分卷都在本目录。
pause
exit /b 1
