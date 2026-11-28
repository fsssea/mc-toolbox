@echo off
cd /d "%~dp0"
echo 正在合并 Windows 安装包...
copy /b "MC-Toolbox-Windows-1.2.1.zip.part00"+"MC-Toolbox-Windows-1.2.1.zip.part01" "MC-Toolbox-Windows-1.2.1.zip"
if errorlevel 1 goto fail
echo.
echo 合并完成，正在校验 SHA-256...
certutil -hashfile "MC-Toolbox-Windows-1.2.1.zip" SHA256
echo.
echo 正确值应为 e179cc0f5203588e818d095a4bb37b6ba960a9eaa9ca1a08e27286da6289dc42
pause
exit /b 0
:fail
echo 合并失败，请确认两个分卷都在本目录。
pause
exit /b 1
