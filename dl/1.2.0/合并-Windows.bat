@echo off
cd /d "%~dp0"
echo 正在合并 Windows 安装包...
copy /b "MC-Toolbox-Windows-1.2.0.zip.part00"+"MC-Toolbox-Windows-1.2.0.zip.part01" "MC-Toolbox-Windows-1.2.0.zip"
if errorlevel 1 goto fail
echo.
echo 合并完成，正在校验 SHA-256...
certutil -hashfile "MC-Toolbox-Windows-1.2.0.zip" SHA256
echo.
echo 正确值应为 61a62607db190f3e7078ad2540dc3a3ade0aac32258203059054ae48c211825d
pause
exit /b 0
:fail
echo 合并失败，请确认两个分卷都在本目录。
pause
exit /b 1
