; TerAI NSIS installer hooks.
;
; POSTINSTALL:
;   1. Run setup-pi.ps1, which installs the bundled pi runtime into the user
;      profile (%USERPROFILE%\.pi\agent + %LOCALAPPDATA%\pi-node\current) only
;      when pi is not already installed on this computer.
;   2. If no pi credentials exist yet (fresh PC), ask the user to sign in and
;      open the interactive login helper in a terminal window.

!macro NSIS_HOOK_POSTINSTALL
  DetailPrint "Checking for pi..."
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\pi-payload\scripts\setup-pi.ps1" -AppDir "$INSTDIR"'
  Pop $0
  StrCmp $0 "2" terai_pi_setup_failed terai_pi_setup_check

terai_pi_setup_failed:
  IfSilent terai_pi_setup_done
  MessageBox MB_OK|MB_ICONEXCLAMATION "TerAI could not install pi automatically.$\r$\n$\r$\nInstall pi from https://pi.dev and reopen TerAI."
  Goto terai_pi_setup_done

terai_pi_setup_check:
  DetailPrint "Checking pi sign-in..."
  IfFileExists "$PROFILE\.pi\agent\auth.json" terai_pi_signed_in
  IfSilent terai_pi_setup_done
  MessageBox MB_YESNO|MB_ICONQUESTION "pi needs a signed-in account or API key to answer your messages.$\r$\n$\r$\nSign in to pi now? A terminal window will open where you can sign in with your browser or an API key." IDNO terai_pi_setup_done
  Exec 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\pi-payload\scripts\pi-login.ps1"'
  Goto terai_pi_setup_done

terai_pi_signed_in:
terai_pi_setup_done:
!macroend
