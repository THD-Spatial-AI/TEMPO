; TEMPO Custom NSIS Installer Script
; Enables visible progress detail log and smooth progress bar

; Smooth animated progress bar during installation
!define MUI_INSTFILESPAGE_PROGRESSBAR "smooth"

; Called at the very end of the installation section, after all files are extracted.
!macro customInstall
  SetDetailsPrint both
  SetDetailsView show
  DetailPrint ""
  DetailPrint "TEMPO has been successfully installed."
  DetailPrint "Location: $INSTDIR"
  DetailPrint ""
  DetailPrint "First launch: TEMPO will set up a Python environment automatically."
  DetailPrint "This takes a few minutes and requires an internet connection."
  DetailPrint ""

  ; An in-app update (--updated) keeps the setup marker and Python environments,
  ; so TEMPO starts straight away; engine venvs re-sync their pins on start.
  ${ifNot} ${isUpdated}
    ; Delete the setup-version marker so the app ALWAYS shows the setup wizard
    ; on the first launch after this installation, even if a previous version was installed.
    ; Clear markers in both current and legacy userData folders.
    ; Legacy name is kept for backward compatibility with previous builds.
    Delete "$APPDATA\TEMPO\setup-version.json"
    Delete "$APPDATA\calliope_visualizator\setup-version.json"

    ; Remove stale Python environments so old dependencies cannot survive reinstall.
    RMDir /r "$APPDATA\TEMPO\calliope-venv"
    RMDir /r "$APPDATA\calliope_visualizator\calliope-venv"

    DetailPrint "Setup markers and stale Python envs cleared (TEMPO + legacy paths)."
  ${endIf}
  DetailPrint ""
  DetailPrint "To start TEMPO, use the Desktop shortcut or the Start Menu."
!macroend

; Runs on uninstall AND when an update replaces the old version (${isUpdated}).
; User data must survive updates, so deleting it only ever happens on a real
; uninstall, and only if the user says so.
!macro customUnInstall
  SetDetailsPrint both
  SetDetailsView show

  ; electron always uses per-user app data, even for a per-machine install
  ${if} $installMode == "all"
    SetShellVarContext current
  ${endif}

  ; Stop TEMPO's own leftover services so their files can be removed. Matching on
  ; the executable path leaves other applications' processes alone.
  DetailPrint "Stopping TEMPO services..."
  nsExec::Exec `powershell -NoProfile -NonInteractive -Command "Get-CimInstance Win32_Process | Where-Object { $$_.Name -notlike 'Uninstall*' -and ($$_.ExecutablePath -like '$INSTDIR\*' -or $$_.ExecutablePath -like '$APPDATA\TEMPO\*') } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"`
  Pop $0

  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete your TEMPO data?$\r$\n$\r$\nThis permanently removes your saved models and results, and the Python environments TEMPO installed.$\r$\n$\r$\nChoose No to keep them for a future reinstall." /SD IDNO IDNO tempoKeepData
      DetailPrint "Removing TEMPO data..."
      RMDir /r "$APPDATA\TEMPO"
      RMDir /r "$APPDATA\calliope_visualizator"
      RMDir /r "$LOCALAPPDATA\TEMPO"
    tempoKeepData:
  ${endIf}

  ${if} $installMode == "all"
    SetShellVarContext all
  ${endif}
!macroend
