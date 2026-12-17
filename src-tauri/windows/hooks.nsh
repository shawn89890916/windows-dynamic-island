!ifdef DI_PET_SETUP
  !define MUI_FINISHPAGE_RUN_TEXT "Run Dynamic Island + install and start Starry Wolf (~215 MB)"
!endif

; The notifications sparse package (src/providers/notifications/package.rs)
; lives in the app data folder. Uninstalling with "delete app data" wipes that
; folder but leaves the package registered, and from then on Windows refuses to
; start the exe ("Installation failed") because its embedded manifest links it
; to the broken package. Drop the package whenever its manifest is gone; the
; app registers it again when notifications are turned back on.
!macro DI_REMOVE_BROKEN_PACKAGE
  Push $0
  nsExec::Exec `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$p = Get-AppxPackage -Name DynamicIsland; if ($$p) { $$m = if ($$p.InstallLocation) { Join-Path $$p.InstallLocation 'AppxManifest.xml' }; $$broken = (-not $$m) -or (-not (Test-Path $$m)) -or ($$p.Status -ne 'Ok'); if (-not $$broken) { try { [xml]$$x = Get-Content -LiteralPath $$m -Raw; if ($$x.Package.Identity.Version -ne $$p.Version) { $$broken = $$true } } catch { $$broken = $$true } }; if ($$broken) { $$p | Remove-AppxPackage } }"`
  Pop $0
  Pop $0
!macroend

; Read the old installation before the NSIS updater replaces the executable.
Var DI_UPDATE_FROM
; Repairs installations already broken by an earlier uninstall.
!macro NSIS_HOOK_PREINSTALL
  !ifdef DI_PET_SETUP
    SetDetailsPrint both
    DetailPrint "Pet Edition: installing and starting Coopanion (~215 MB) on first launch"
  !endif
  StrCpy $DI_UPDATE_FROM ""
  IfFileExists "$INSTDIR\${MAINBINARYNAME}.exe" 0 +2
    ReadRegStr $DI_UPDATE_FROM SHCTX "${UNINSTKEY}" "DisplayVersion"
  !insertmacro DI_REMOVE_BROKEN_PACKAGE
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !ifdef DI_PET_SETUP
    CreateDirectory "$APPDATA\${BUNDLEID}"
    Push $0
    ClearErrors
    FileOpen $0 "$APPDATA\${BUNDLEID}\pet-setup.pending" w
    ${IfNot} ${Errors}
      FileClose $0
    ${Else}
      MessageBox MB_ICONEXCLAMATION|MB_OK "Open Settings > Plugins > Starry Wolf to finish desktop pet setup." /SD IDOK
    ${EndIf}
    Pop $0
  !endif
  ; Use the same app config directory as the runtime’s persisted settings.
  ${If} $DI_UPDATE_FROM == ""
    Delete "$APPDATA\${BUNDLEID}\update-notice.pending"
  ${ElseIf} $DI_UPDATE_FROM != "${VERSION}"
    Push $0
    CreateDirectory "$APPDATA\${BUNDLEID}"
    ClearErrors
    FileOpen $0 "$APPDATA\${BUNDLEID}\update-notice.pending" w
    ${IfNot} ${Errors}
      FileWrite $0 "$DI_UPDATE_FROM|${VERSION}"
      FileClose $0
    ${EndIf}
    Pop $0
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro DI_REMOVE_BROKEN_PACKAGE
!macroend
