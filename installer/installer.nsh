; Extra install steps for Jot (included by electron-builder's NSIS installer).

!macro customInstall
  ; `note` and `jot` commands in any terminal and in Win+R (current user's PATH).
  nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\cli\bin\path.ps1" -Add'
!macroend

!macro customUnInstall
  ; Take the commands off PATH and remove the "Start with Windows" entry (not when this is an upgrade).
  ; Notes in %USERPROFILE%\Jot are never touched.
  ${ifNot} ${isUpdated}
    nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\cli\bin\path.ps1" -Remove'
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Jot"
  ${endIf}
!macroend
