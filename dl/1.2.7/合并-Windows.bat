@echo off
cd /d "%~dp0"
echo 正在合并 Windows 安装包...
copy /b "MC-Toolbox-Windows-1.2.7.zip.part00"+"MC-Toolbox-Windows-1.2.7.zip.part01" "MC-Toolbox-Windows-1.2.7.zip"
if errorlevel 1 goto fail
echo.
echo 合并完成，正在校验 SHA-256...
certutil -hashfile "MC-Toolbox-Windows-1.2.7.zip" SHA256
echo.
echo 正确值应为 9d95423b63398765fd4837dedea39acdfac925d066d63ce6a184e7bc64bd3775
pause
exit /b 0
:fail
echo 合并失败，请确认两个分卷都在本目录。
pause
exit /b 1
