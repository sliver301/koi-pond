; Koi installer additions (included by electron-builder's NSIS template).
; Per-user install, no admin. When Koi is already installed, say what will happen:
; "Koi X is installed. Update to Y?" The installer then closes Koi, replaces the app,
; keeps the settings in %APPDATA%\Koi and starts Koi again.

!macro customInit
  ReadRegStr $0 HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
  ${If} $0 != ""
  ${AndIfNot} ${Silent}
    ${If} $0 == "${VERSION}"
      MessageBox MB_YESNO|MB_ICONQUESTION "Koi ${VERSION} is already installed.$\r$\n$\r$\nInstall it again? Your settings are kept." IDYES koi_go
      Quit
    ${Else}
      MessageBox MB_YESNO|MB_ICONQUESTION "Koi $0 is installed.$\r$\n$\r$\nUpdate to Koi ${VERSION}? Koi will close, update and start again. Your settings are kept." IDYES koi_go
      Quit
    ${EndIf}
    koi_go:
  ${EndIf}
!macroend
