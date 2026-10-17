; OneProfile's own steps in its Windows installer and uninstaller, which electron-builder's NSIS
; templates run (package.json's build.nsis.include; docs/windows.md, "Installing over an open
; OneProfile"). Checked on a Windows runner by .github/workflows/windows-installer.yml.
;
; - customCheckAppRunning, as the installer starts (and the uninstaller): every OneProfile process
;   from the install folder is closed, as its window's close button does, given 20 s to quit as
;   it does (it stops a run, and gives up the account's session); what is left is then ended, until
;   none is, for up to a minute in all. Only then is the user asked to close it, the box naming the
;   program still running (Retry or Cancel; a silent install, as an update's, gives up).
;   electron-builder's own check gave up after 2 tries in a few seconds, and found the processes
;   with PowerShell, which a policy can turn off. Each step, with every process it found, is
;   appended to %LOCALAPPDATA%\OneProfile\install.log, which the box names, for the user to send.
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
; How many OneProfile processes the last pass found, and the first of them: its id and program.
Var appProcesses
Var appPid
Var appPath
; The program isOneProfile last looked at.
Var processPath
; What the checks found and did, for a customer to send (docs/windows.md): a line each, appended.
Var logFile
; 1 while a pass writes each OneProfile process it finds to the log.
Var logPass

!ifdef BUILD_UNINSTALLER
  !define logWho "uninstaller"
!else
  !define logWho "installer"
!endif

!macro oneProfileFunctions UN
  ; Appends the line on the stack to $logFile, after the time and this program's version.
  Function ${UN}log
    Exch $0
    Push $1
    Push $2
    Push $3
    Push $4
    Push $5
    Push $6
    Push $7
    Push $8
    ${If} $logFile == ""
      CreateDirectory "$LOCALAPPDATA\${PRODUCT_NAME}"
      StrCpy $logFile "$LOCALAPPDATA\${PRODUCT_NAME}\install.log"
    ${EndIf}
    ; A SYSTEMTIME: year, month, day of the week, day, hour, minute, second, ms.
    System::Call '*(&i16) p .r1'
    System::Call 'kernel32::GetLocalTime(p r1)'
    System::Call '*$1(&i2 .r2, &i2 .r3, &i2, &i2 .r4, &i2 .r5, &i2 .r6, &i2 .r7)'
    System::Free $1
    IntFmt $3 "%02d" $3
    IntFmt $4 "%02d" $4
    IntFmt $5 "%02d" $5
    IntFmt $6 "%02d" $6
    IntFmt $7 "%02d" $7
    ClearErrors
    FileOpen $1 $logFile a
    ${IfNot} ${Errors}
      FileSeek $1 0 END $8
      ; UTF-16 with its byte order mark, which Notepad reads, as the paths may be in any language.
      ${If} $8 = 0
        FileWriteWord $1 0xFEFF
      ${EndIf}
      FileWriteUTF16LE $1 "$2-$3-$4 $5:$6:$7 ${logWho} ${VERSION}: $0$\r$\n"
      FileClose $1
    ${EndIf}
    ClearErrors
    Pop $8
    Pop $7
    Pop $6
    Pop $5
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd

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
          StrCpy $processPath $3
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

  ; One pass over every process: OneProfile's are counted in $appProcesses (the first in $appPid and
  ; $appPath), and with $R8 "end", ended as Task Manager's End task does. With $logPass 1, each is
  ; logged.
  Function ${UN}oneProfilePass
    Push $0
    Push $1
    Push $2
    Push $3
    Push $4
    Push $5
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
          ${If} $appProcesses = 1
            StrCpy $appPid $0
            StrCpy $appPath $processPath
          ${EndIf}
          ${If} $logPass = 1
            Push "  process $0: $processPath"
            Call ${UN}log
          ${EndIf}
          ${If} $R8 == "end"
            ; PROCESS_TERMINATE
            System::Call 'kernel32::OpenProcess(i 0x0001, i 0, i r0) p .r1 ?e'
            Pop $5
            ${If} $1 <> 0
              System::Call 'kernel32::TerminateProcess(p r1, i 1) i .r5 ?e'
              Pop $4
              System::Call 'kernel32::CloseHandle(p r1)'
              ${If} $5 = 0
              ${AndIf} $logPass = 1
                Push "  process $0 couldn't be ended: error $4"
                Call ${UN}log
              ${EndIf}
            ${ElseIf} $logPass = 1
              ; 5, access denied: it runs as administrator, or as another account.
              Push "  process $0 can't be ended: Windows refused it (error $5)"
              Call ${UN}log
            ${EndIf}
          ${EndIf}
        ${EndIf}
        System::Call 'kernel32::Process32NextW(p r2, p r3) i .r4'
      ${Loop}
      System::Free $3
      System::Call 'kernel32::CloseHandle(p r2)'
    ${EndIf}
    Pop $5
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
    System::Call 'kernel32::GetCommandLineW() w .r0'
    ; Windows' own version, as it records it (e.g. 10.0.19045), for the log.
    ReadRegStr $1 HKLM "Software\Microsoft\Windows NT\CurrentVersion" CurrentMajorVersionNumber
    ReadRegStr $R8 HKLM "Software\Microsoft\Windows NT\CurrentVersion" CurrentBuildNumber
    Push "started on Windows $1 build $R8: $0"
    Call ${UN}log
    StrCpy $appFolder "$INSTDIR"
    System::Call 'kernel32::GetLongPathNameW(w "$INSTDIR", w .r0, i ${NSIS_MAX_STRLEN}) i .r1'
    ${If} $1 <> 0
      StrCpy $appFolder $0
    ${EndIf}
    StrCpy $appFolder "$appFolder\"
    Push "looking for OneProfile running from $appFolder"
    Call ${UN}log
    StrCpy $R8 "count"
    StrCpy $logPass 1
    Call ${UN}oneProfilePass
    StrCpy $logPass 0
    ${If} $appProcesses = 0
      Push "  none"
      Call ${UN}log
    ${Else}
      DetailPrint "$(appClosing)"
      Push "closing their windows"
      Call ${UN}log
      Call ${UN}closeOneProfileWindows
      ; How long it has waited, in ms.
      StrCpy $R9 0
      ${Do}
        Sleep 250
        IntOp $R9 $R9 + 250
        ${If} $R9 = 20000
          Push "$appProcesses still running after 20 s: ending them"
          Call ${UN}log
          StrCpy $R8 "end"
          StrCpy $logPass 1
        ${EndIf}
        Call ${UN}oneProfilePass
        StrCpy $logPass 0
        ${If} $appProcesses = 0
          Push "  all closed after $R9 ms"
          Call ${UN}log
          ${ExitDo}
        ${EndIf}
        ${If} $R9 >= 60000
          ; What is left, as it is now.
          StrCpy $R8 "count"
          StrCpy $logPass 1
          Push "$appProcesses still running after 60 s:"
          Call ${UN}log
          Call ${UN}oneProfilePass
          StrCpy $logPass 0
          ${If} $appProcesses = 0
            ${ExitDo}
          ${EndIf}
          MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${PRODUCT_NAME} cannot be closed. This program is still running:$\r$\n$\r$\n$appPath$\r$\n(process $appPid)$\r$\n$\r$\nClose it, or restart the computer, then click Retry. What the ${logWho} found is in:$\r$\n$logFile" /SD IDCANCEL IDRETRY retry
          Push "Cancel: quitting"
          Call ${UN}log
          Quit
          retry:
          Push "Retry"
          Call ${UN}log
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
    ReadRegStr $R1 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
    ${If} $R0 == ""
      Push "no installed version in Settings > Apps"
      Call log
    ${Else}
      !insertmacro GetInQuotes $R0 "$R0"
      ${If} ${FileExists} "$R0"
        ClearErrors
        SetOverwrite try
        File "/oname=$R0" "${UNINSTALLER_OUT_FILE}"
        SetOverwrite lastused
        ${If} ${Errors}
          Push "installed: $R1; its uninstaller $R0 couldn't be replaced, so it runs as it is"
        ${Else}
          Push "installed: $R1; its uninstaller $R0 replaced with this version's, which removes it now"
        ${EndIf}
        Call log
      ${Else}
        Push "installed: $R1; its uninstaller $R0 isn't there, so its files are written over"
        Call log
      ${EndIf}
    ${EndIf}
    ClearErrors
  !endif
!macroend
