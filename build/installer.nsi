; Tool Render Sekawan Jaya — direct NSIS installer (built with makensis).
; UPDATE RULE, stable across versions — do not change these values:
;   APP_ID / uninstall registry key : id.sekawanjaya.toolrender
;   Default install folder          : %LOCALAPPDATA%\Programs\Tool Render Sekawan Jaya
;   User data folder (never touched by install/update):
;                                     %APPDATA%\tool-render-sekawan-jaya
; Installing a newer version over an older one reuses the recorded
; install folder, overwrites program files in place, and leaves user
; data + the active license (including Lifetime offline) untouched:
; no re-registration, no re-activation.

Unicode True
!include "MUI2.nsh"
!include "LogicLib.nsh"

!define APP_NAME "Tool Render Sekawan Jaya"
!define APP_VERSION "1.4.1"
!define APP_ID "id.sekawanjaya.toolrender"
!define APP_PUBLISHER "Sekawan Jaya Multimedia"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"
!define PAYLOAD "..\dist\win-unpacked"

Name "${APP_NAME}"
!ifdef OUTDIR
OutFile "${OUTDIR}\ToolRenderSekawanJaya-Setup-v${APP_VERSION}-windows-x64.exe"
!else
OutFile "..\..\your_files\tool-render-sekawan-jaya-exe\ToolRenderSekawanJaya-Setup-v${APP_VERSION}-windows-x64.exe"
!endif
InstallDir "$LOCALAPPDATA\Programs\${APP_NAME}"
; Reuse the previous version's install folder on update.
InstallDirRegKey HKCU "${UNINST_KEY}" "InstallLocation"
RequestExecutionLevel user
SetCompressor lzma
BrandingText "${APP_PUBLISHER}"

VIProductVersion "1.4.1.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "CompanyName" "${APP_PUBLISHER}"
VIAddVersionKey "FileVersion" "${APP_VERSION}"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"
VIAddVersionKey "FileDescription" "${APP_NAME} Setup"
VIAddVersionKey "LegalCopyright" "Sekawan Jaya Multimedia"

!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_NAME}.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Jalankan ${APP_NAME} sekarang"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH
!insertmacro MUI_LANGUAGE "Indonesian"

Function CloseRunningApp
  ; Close the old app by process image name (window-title checks miss
  ; renamed/versioned titles and locked files then survive the update).
  ; Graceful first, force only if it is still alive. User data and the
  ; license in %APPDATA% are not touched.
  nsExec::ExecToLog 'taskkill /IM "${APP_NAME}.exe"'
  Sleep 1500
  nsExec::ExecToLog 'taskkill /F /IM "${APP_NAME}.exe"'
  Sleep 500
FunctionEnd

Function .onInit
  Call CloseRunningApp
FunctionEnd

Section "Install"
  Call CloseRunningApp
  ; ROOT CAUSE of the v1.3.0 -> v1.3.1 failed update: v1.3.0 shipped
  ; resources\app.asar, v1.3.1+ ships resources\app\ folder. The old
  ; installer only added/overwrote files, so app.asar survived and
  ; Electron loads app.asar before the app folder: the OLD version
  ; kept opening. Delete every stale program payload before copying.
  Delete "$INSTDIR\resources\app.asar"
  RMDir /r "$INSTDIR\resources\app"
  RMDir /r "$INSTDIR\resources\python"
  RMDir /r "$INSTDIR\resources\python-tools"
  Delete "$INSTDIR\Uninstall ${APP_NAME}.exe"
  SetOverwrite on
  SetOutPath "$INSTDIR"
  File /r "${PAYLOAD}\*.*"
  ; Verify the new payload really landed and no stale app.asar remains.
  ${If} ${FileExists} "$INSTDIR\resources\app.asar"
    MessageBox MB_OK|MB_ICONSTOP "Update gagal: file versi lama masih ada. Tutup aplikasi lalu jalankan Setup lagi."
    Abort
  ${EndIf}
  ${IfNot} ${FileExists} "$INSTDIR\resources\app\package.json"
    MessageBox MB_OK|MB_ICONSTOP "Update gagal: file versi baru tidak terpasang. Jalankan Setup lagi."
    Abort
  ${EndIf}
  WriteUninstaller "$INSTDIR\Uninstall ${APP_NAME}.exe"

  Delete "$DESKTOP\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\Uninstall ${APP_NAME}.lnk"
  CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_NAME}.exe" "" "$INSTDIR\${APP_NAME}.exe" 0
  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_NAME}.exe"
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\Uninstall ${APP_NAME}.lnk" "$INSTDIR\Uninstall ${APP_NAME}.exe"

  ; Stable uninstall registration (same key every version, so Settings >
  ; Apps shows one entry whose version updates in place).
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${APP_NAME}.exe"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall ${APP_NAME}.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall ${APP_NAME}.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ; NOTE: %APPDATA%\tool-render-sekawan-jaya is intentionally never
  ; read, moved, or deleted here. Projects, settings, and the active
  ; license survive every update.
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\Uninstall ${APP_NAME}.lnk"
  RMDir "$SMPROGRAMS\${APP_NAME}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"

  MessageBox MB_YESNO|MB_ICONQUESTION "Hapus juga data proyek, pengaturan, dan lisensi ${APP_NAME} di perangkat ini?$\n$\nPilih No bila data dan lisensi ingin dipertahankan untuk instal ulang / update." IDNO keepData
    RMDir /r "$APPDATA\tool-render-sekawan-jaya"
  keepData:
SectionEnd
