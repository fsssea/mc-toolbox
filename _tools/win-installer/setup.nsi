; MC 工具箱 Windows 安装程序（NSIS，当前用户安装版）
; 目标：
;   1. 双击 setup.exe 一路下一步，不弹管理员授权（UAC），受限账户也能装；
;   2. 装到当前用户自己的目录（%LOCALAPPDATA%\Programs），不动系统盘受保护区域；
;   3. 桌面和开始菜单自动出现跟随系统语言的图标，不用手动解压、不用手动建快捷方式；
;   4. 卸载入口同时写进 32 / 64 位两套注册表视图，设置里一定能看到。
Unicode true
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"

!define VER "1.3.0-beta25"
!define APPEXE "MC工具箱.exe"
!define REGPATH "Software\Microsoft\Windows\CurrentVersion\Uninstall\MCToolbox"
!define APPKEY "Software\MCToolbox"

Name "MC Toolbox ${VER}"
OutFile "MC-Toolbox-Windows-${VER}-setup.exe"

; 关键改动一：装到当前用户目录，不需要管理员
InstallDir "$LOCALAPPDATA\Programs\MC Toolbox"
InstallDirRegKey HKCU "${APPKEY}" "InstallDir"

; 关键改动二：权限声明改成普通用户
RequestExecutionLevel user

BrandingText "MC Toolbox ${VER}"
VIProductVersion "1.3.0.25"
VIAddVersionKey "ProductName" "MC Toolbox"
VIAddVersionKey "FileDescription" "MC 工具箱安装程序"
VIAddVersionKey "FileVersion" "${VER}"
VIAddVersionKey "ProductVersion" "${VER}"
VIAddVersionKey "LegalCopyright" "MIT License"

Icon "app.ico"
UninstallIcon "app.ico"

!define MUI_ABORTWARNING
!define MUI_ICON "app.ico"
!define MUI_UNICON "app.ico"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APPEXE}"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "TradChinese"
!insertmacro MUI_LANGUAGE "Japanese"
!insertmacro MUI_LANGUAGE "Korean"

; 卸载信息写两遍（64 位视图 + 32 位视图），保证“设置 → 应用”里不会因为位数看不到
!macro WriteUninstallRegs VIEW
  SetRegView ${VIEW}
  WriteRegStr HKCU "${APPKEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${REGPATH}" "DisplayName" "MC Toolbox"
  WriteRegStr HKCU "${REGPATH}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${REGPATH}" "Publisher" "MC Toolbox"
  WriteRegStr HKCU "${REGPATH}" "DisplayIcon" "$INSTDIR\${APPEXE}"
  WriteRegStr HKCU "${REGPATH}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REGPATH}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${REGPATH}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${REGPATH}" "NoModify" 1
  WriteRegDWORD HKCU "${REGPATH}" "NoRepair" 1
  WriteRegDWORD HKCU "${REGPATH}" "EstimatedSize" "$R2"
!macroend

!macro DeleteUninstallRegs VIEW
  SetRegView ${VIEW}
  DeleteRegKey HKCU "${REGPATH}"
  DeleteRegKey HKCU "${APPKEY}"
!macroend

; 桌面图标名字：按 Windows 自己的界面语言挑，跟软件里选的语言无关
; $R0 = 桌面/开始菜单里显示的名字
Function .onInit
  ; 2052 简中、1028 繁中、1041 日文、1042 韩文，其余按英文
  System::Call "kernel32::GetUserDefaultUILanguage() i .r1"
  StrCpy $R0 "MC Toolbox"
  ${If} $R1 == 2052
    StrCpy $R0 "MC工具箱"
  ${ElseIf} $R1 == 1028
    StrCpy $R0 "MC工具箱"
  ${ElseIf} $R1 == 3076
    StrCpy $R0 "MC工具箱"
  ${ElseIf} $R1 == 1041
    StrCpy $R0 "MCツールボックス"
  ${ElseIf} $R1 == 1042
    StrCpy $R0 "MC 툴박스"
  ${EndIf}

  ; 已经装过就提示一下，覆盖安装不会丢设置和数据
  ReadRegStr $0 HKCU "${REGPATH}" "UninstallString"
  ${If} $0 != ""
    MessageBox MB_YESNO|MB_ICONQUESTION "检测到已经安装过 MC 工具箱，继续会覆盖安装（设置和数据不会丢）。要继续吗？" IDYES +2
    Abort
  ${EndIf}
FunctionEnd

Section "主程序" SecMain
  ; 只给当前用户建快捷方式
  SetShellVarContext current

  SetOutPath "$INSTDIR"
  ; 整个程序目录一起铺进去（内核、内置引擎、网页资源都在里面）
  File /r "app\*.*"

  ; 开始菜单
  CreateDirectory "$SMPROGRAMS\$R0"
  CreateShortCut "$SMPROGRAMS\$R0\$R0.lnk" "$INSTDIR\${APPEXE}" "" "$INSTDIR\${APPEXE}" 0
  CreateShortCut "$SMPROGRAMS\$R0\卸载 $R0.lnk" "$INSTDIR\Uninstall.exe"

  ; 桌面
  CreateShortCut "$DESKTOP\$R0.lnk" "$INSTDIR\${APPEXE}" "" "$INSTDIR\${APPEXE}" 0

  ; 卸载程序 + 设置里的卸载信息（两个注册表视图都写）
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $2 "0x%08X" $0
  !insertmacro WriteUninstallRegs 64
  !insertmacro WriteUninstallRegs 32
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  ; 四种语言的快捷方式都清一遍，免得用户换过系统语言后留下孤儿图标
  Delete "$DESKTOP\MC Toolbox.lnk"
  Delete "$DESKTOP\MC工具箱.lnk"
  Delete "$DESKTOP\MCツールボックス.lnk"
  Delete "$DESKTOP\MC 툴박스.lnk"
  Delete "$SMPROGRAMS\MC Toolbox\MC Toolbox.lnk"
  Delete "$SMPROGRAMS\MC Toolbox\卸载 MC Toolbox.lnk"
  Delete "$SMPROGRAMS\MC工具箱\MC工具箱.lnk"
  Delete "$SMPROGRAMS\MC工具箱\卸载 MC工具箱.lnk"
  Delete "$SMPROGRAMS\MCツールボックス\MCツールボックス.lnk"
  Delete "$SMPROGRAMS\MCツールボックス\卸载 MCツールボックス.lnk"
  Delete "$SMPROGRAMS\MC 툴박스\MC 툴박스.lnk"
  Delete "$SMPROGRAMS\MC 툴박스\卸载 MC 툴박스.lnk"
  RMDir "$SMPROGRAMS\MC Toolbox"
  RMDir "$SMPROGRAMS\MC工具箱"
  RMDir "$SMPROGRAMS\MCツールボックス"
  RMDir "$SMPROGRAMS\MC 툴박스"

  ; 只删程序目录；%APPDATA%\MC工具箱 里的设置和数据留着，重装能接着用
  RMDir /r "$INSTDIR"
  !insertmacro DeleteUninstallRegs 64
  !insertmacro DeleteUninstallRegs 32
SectionEnd
