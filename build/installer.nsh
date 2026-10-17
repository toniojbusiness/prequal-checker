; OneProfile's own steps in its Windows installer and uninstaller, which electron-builder's NSIS
; templates run (package.json's build.nsis.include; docs/windows.md, "Installing over a running
; OneProfile"). Checked on a Windows runner by .github/workflows/windows-installer.yml.
;
; - customCheckAppRunning, as the installer starts (and the uninstaller): every OneProfile process
;   from the install folder is closed, as its window's close button does, given 20 s to quit as
;   it does (it stops a run, and gives up the account's session); what is left is then ended, until
;   none is, for up to a minute in all. Only then is the user asked to close it (Retry or Cancel; a
;   silent install, as an update's, gives up). electron-builder's own check gave up after 2 tries in
;   a few seconds, and found the processes with PowerShell, which a policy can turn off.
; - Then the installer puts its own uninstaller in place of the one the installed version left,
;   which the template runs to remove that version's files before it installs. Every Windows
;   installer up to 1.2.6 was built on a Mac, whose electron-builder writes an uninstaller that
;   fails NSIS's integrity check (electron-builder #10258): it can't start, so the template tried
;   it 5 times, said OneProfile "cannot be closed" whatever the user did, and then "Failed to
;   uninstall old application files". This version's, built on Windows, runs and does what the old
;   one would have (the template's uninstaller is the same), closing OneProfile as above first.

!include LogicLib.nsh

; "<install folder>\" in its long form: the start of every OneProfile process's program path.
Var appFolder
; How many OneProfile processes the last pass found.
Var appProcesses

!macro oneProfileFunctions UN
  ; Whether process $0 runs a program from $appFolder (and isn't this installer): $1 1 or 0.
  Function ${UN}isOneProfile
    Push $2
    Push $3
    Push $4
    StrCpy $1 0
    System::Call 'kernel32::GetCurrentProcessId() i .r2'
    ${If} $0 <> $2
      ; PROCESS_QUERY_LIMITED_INFORMATION
      System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i r0) p .r2'
      ${If} $2 <> 0
        System::Call 'kernel32::QueryFullProcessImageNameW(p r2, i 0, w .r3, *i ${NSIS_MAX_STRLEN}) i .r4'
        System::Call 'kernel32::CloseHandle(p r2)'
        ${If} $4 <> 0
          StrLen $4 $appFolder
          StrCpy $3 $3 $4
          ; Case-insensitive, as Windows' paths are.
          ${If} $3 == $appFolder
            StrCpy $1 1
          ${EndIf}
        ${EndIf}
      ${EndIf}
    ${EndIf}
    Pop $4
    Pop $3
    Pop $2
  FunctionEnd

  ; One pass over every process: OneProfile's are counted in $appProcesses, and with $R8 "end",
  ; ended as Task Manager's End task does.
  Function ${UN}oneProfilePass
    Push $0
    Push $1
    Push $2
    Push $3
    Push $4
    StrCpy $appProcesses 0
    ; TH32CS_SNAPPROCESS
    System::Call 'kernel32::CreateToolhelp32Snapshot(i 2, i 0) p .r2'
    ${If} $2 <> -1
      ; A PROCESSENTRY32W: 9 fields of 4 bytes in this 32-bit installer, then the 260-character name.
      System::Alloc 556
      Pop $3
      System::Call '*$3(i 556)'
      System::Call 'kernel32::Process32FirstW(p r2, p r3) i .r4'
      ${DoWhile} $4 <> 0
        System::Call '*$3(i, i, i .r0)'
        Call ${UN}isOneProfile
        ${If} $1 = 1
          IntOp $appProcesses $appProcesses + 1
          ${If} $R8 == "end"
            ; PROCESS_TERMINATE
            System::Call 'kernel32::OpenProcess(i 0x0001, i 0, i r0) p .r1'
            ${If} $1 <> 0
              System::Call 'kernel32::TerminateProcess(p r1, i 1)'
              System::Call 'kernel32::CloseHandle(p r1)'
            ${EndIf}
          ${EndIf}
        ${EndIf}
        System::Call 'kernel32::Process32NextW(p r2, p r3) i .r4'
      ${Loop}
      System::Free $3
      System::Call 'kernel32::CloseHandle(p r2)'
    ${EndIf}
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd

  ; Asks each OneProfile window to close, as its close button does: Electron's windows are all of
  ; class Chrome_WidgetWin_1, and the app quits once its last is closed.
  Function ${UN}closeOneProfileWindows
    Push $0
    Push $1
    Push $2
    StrCpy $2 0
    ${Do}
      FindWindow $2 "Chrome_WidgetWin_1" "" "" $2
      ${If} $2 = 0
        ${ExitDo}
      ${EndIf}
      System::Call 'user32::GetWindowThreadProcessId(p r2, *i .r0)'
      Call ${UN}isOneProfile
      ${If} $1 = 1
        ; WM_CLOSE
        System::Call 'user32::PostMessageW(p r2, i 0x0010, p 0, p 0)'
      ${EndIf}
    ${Loop}
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd

  ; Closes every OneProfile process from the install folder (see the top), or quits the installer.
  Function ${UN}closeOneProfile
    Push $0
    Push $1
    Push $R8
    Push $R9
    StrCpy $appFolder "$INSTDIR"
    System::Call 'kernel32::GetLongPathNameW(w "$INSTDIR", w .r0, i ${NSIS_MAX_STRLEN}) i .r1'
    ${If} $1 <> 0
      StrCpy $appFolder $0
    ${EndIf}
    StrCpy $appFolder "$appFolder\"
    StrCpy $R8 "count"
    Call ${UN}oneProfilePass
    ${If} $appProcesses <> 0
      DetailPrint "$(appClosing)"
      Call ${UN}closeOneProfileWindows
      ; How long it has waited, in ms.
      StrCpy $R9 0
      ${Do}
        Sleep 250
        IntOp $R9 $R9 + 250
        ${If} $R9 >= 20000
          StrCpy $R8 "end"
        ${EndIf}
        Call ${UN}oneProfilePass
        ${If} $appProcesses = 0
          ${ExitDo}
        ${EndIf}
        ${If} $R9 >= 60000
          MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY retry
          Quit
          retry:
          StrCpy $R8 "count"
          StrCpy $R9 0
          Call ${UN}closeOneProfileWindows
        ${EndIf}
      ${Loop}
    ${EndIf}
    Pop $R9
    Pop $R8
    Pop $1
    Pop $0
  FunctionEnd
!macroend

!ifdef BUILD_UNINSTALLER
  !insertmacro oneProfileFunctions "un."
!else
  !insertmacro oneProfileFunctions ""
!endif

!macro customCheckAppRunning
  !ifdef BUILD_UNINSTALLER
    Call un.closeOneProfile
  !else
    Call closeOneProfile
    ; This version's uninstaller in place of the installed version's (see the top), where there is one.
    ReadRegStr $R0 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
    ${If} $R0 != ""
      !insertmacro GetInQuotes $R0 "$R0"
      ${If} ${FileExists} "$R0"
        SetOverwrite try
        File "/oname=$R0" "${UNINSTALLER_OUT_FILE}"
        SetOverwrite lastused
      ${EndIf}
    ${EndIf}
  !endif
!macroend
