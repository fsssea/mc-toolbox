@echo off
cd /d "%~dp0"
echo 正在合并 Windows 安装包...
copy /b "MC-Toolbox-Windows-1.2.4.zip.part00"+"MC-Toolbox-Windows-1.2.4.zip.part01" "MC-Toolbox-Windows-1.2.4.zip"
if errorlevel 1 goto fail
echo.
echo 合并完成，正在校验 SHA-256...
certutil -hashfile "MC-Toolbox-Windows-1.2.4.zip" SHA256
echo.
echo 正确值应为 2a637c789db0b5150b3055840a77be4cc4614af9b9abc138c3806ac1d04e6652
pause
exit /b 0
:fail
echo 合并失败，请确认两个分卷都在本目录。
pause
exit /b 1
