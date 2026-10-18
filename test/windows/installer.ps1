<#
Installs OneProfile on this PC as a customer does, leaves it as they would, then installs a newer
version over it, and records what happened: every dialog the installers showed (its text, a
screenshot, which process showed it), the processes from the install folder, who held its files
open, each installer's and uninstaller's exit code, and the version left installed. Run by
.github/workflows/windows-installer.yml on a Windows runner (an administrator: it turns on process
auditing, and can stand in for the downloads' CloudFront), never on a customer's PC.

  installer.ps1 -Out <folder> [-Old <installer>] [-New <installer> -Version <its version>]
                [-Running none|once|twice|closed|restart|quit|system -Feed <folder>] [-UseFor <s>]
                [-Unreachable <host>] [-ZipCopy] [-Prior <installer>] [-Uninstalled] [-Cleaned]
                [-Mode interactive|silent] [-SingleCopy] [-Uninstall] [-Handle <handle64.exe>]
                [-Psexec <psexec64.exe>] [-AsCustomer] [-Scripted] [-ExpectClean]

-Old       The version installed first, silently; none for a fresh install.
-New       The installer run over it.
-Running   How OneProfile is left before -New runs: not opened, opened once (from the Start menu),
           opened twice (1.2.6 and older run a copy each time), or opened and then closed with its
           window's close button just before. restart and quit: no installer is run by hand: the
           app finds -New in its update feed, which this PC serves from -Feed in prod's
           CloudFront's name, downloads it, and installs it as its Restart to update button does
           (what the button calls: it shows once signed in), or as it quits. system: opened as
           Windows' SYSTEM account (-Psexec). admin: opened as administrator, with -AsCustomer.
-UseFor    How long OneProfile stays open before it is left as -Running says: 20 s by default, in
           which it checks for updates (10 s in), and downloads one it finds.
-Unreachable  A host the old version can't reach while it is open: its environment's downloads, so
           it finds no newer version there, as when none was published yet.
-ZipCopy   The old version also copied out to Downloads, as a zip's copy is, and opened from there,
           left open to the end.
The customer's history before -New, each step's dialogs recorded but not counted as problems:
-Prior     An installer run over the old version first, as a customer runs it (an earlier release
           tried before -New).
-Uninstalled  The old version then uninstalled as Settings > Apps does, its dialogs answered.
-Cleaned   Then what is left deleted by hand, as a customer clearing up: the install folder, the
           app's data folders and its update downloads.
-Mode      interactive: the installer run as a customer runs it, answering its dialogs as they
           would (OK to close the app; Retry after closing it by hand, twice, then Cancel).
           silent: /S, as the app's own update runs it.
-SingleCopy  Then opens the installed app again, as from the Start menu: it must come to the front
           of the copy already open, and end.
-Scripted  Then runs it as another program on this PC could, each run closed after: as Node
           (ELECTRON_RUN_AS_NODE), with code through NODE_OPTIONS, and with --inspect, none of which
           it may take (its fuses, scripts/release.mjs); then as a script's run does, --snapshot,
           whose run folder in the temp folder must be gone soon after it ends, with no copy of the
           app left running.
-Uninstall Then uninstalls it, as Settings > Apps does.
-AsCustomer  Every installer, the uninstaller and the app (but -Running admin's) run as a
           customer's do: unelevated, with the token of the PC's Explorer (this script runs as
           administrator, as the runner does).
-ExpectLog <text>  Fails unless the installer's log (%LOCALAPPDATA%\OneProfile\install.log, which
           it writes from 1.2.9) holds <text> after -New ran: that the log is written, and names
           what it found.
-ExpectClean  Fails unless every installer and uninstaller ended well, with no dialog but their
           own questions, leaving -Version installed (or nothing, after -Uninstall).
#>
param(
  [Parameter(Mandatory)] [string] $Out,
  [string] $Old = '',
  [string] $New = '',
  [string] $Version = '',
  [ValidateSet('none', 'once', 'twice', 'closed', 'restart', 'quit', 'system', 'admin')] [string] $Running = 'none',
  [string] $Feed = '',
  [int] $UseFor = 20,
  [string] $Unreachable = '',
  [switch] $ZipCopy,
  [string] $Prior = '',
  [switch] $Uninstalled,
  [switch] $Cleaned,
  [string] $Psexec = '',
  [switch] $AsCustomer,
  [ValidateSet('interactive', 'silent')] [string] $Mode = 'interactive',
  [switch] $SingleCopy,
  [switch] $Scripted,
  [switch] $Uninstall,
  [string] $ExpectLog = '',
  [string] $Handle = '',
  [switch] $ExpectClean
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$InstDir = Join-Path $env:LOCALAPPDATA 'Programs\prequal-checker'
$AppExe = Join-Path $InstDir 'OneProfile.exe'
$Log = Join-Path $Out 'log.txt'
$Began = Get-Date
$Problems = New-Object System.Collections.Generic.List[string]
# What went wrong in the customer's history before -New (-Prior, -Uninstalled): recorded, not a problem.
$Earlier = New-Object System.Collections.Generic.List[string]
$History = $false

function Say([string] $line) {
  $stamped = '{0:HH:mm:ss.fff} {1}' -f (Get-Date), $line
  Write-Host $stamped
  Add-Content -Path $Log -Value $stamped
}

function Problem([string] $what) {
  if ($script:History) { Say "in the history before: $what"; $Earlier.Add($what); return }
  Say "PROBLEM: $what"
  $Problems.Add($what)
}

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Win {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, EnumProc cb, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint flags, uint ms, out IntPtr result);
  public static string Text(IntPtr h) { var s = new StringBuilder(4096); GetWindowText(h, s, s.Capacity); return s.ToString(); }
  public static string Class(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, s.Capacity); return s.ToString(); }
  public static uint Pid(IntPtr h) { uint pid; GetWindowThreadProcessId(h, out pid); return pid; }
  /// Every visible dialog-class top-level window: message boxes, and NSIS's own windows.
  public static List<IntPtr> Dialogs() {
    var found = new List<IntPtr>();
    EnumWindows((h, l) => { if (IsWindowVisible(h) && Class(h) == "#32770") found.Add(h); return true; }, IntPtr.Zero);
    return found;
  }
  /// A window's controls' texts, in order, each with its class.
  public static string Contents(IntPtr dialog) {
    var parts = new List<string>();
    EnumChildWindows(dialog, (c, l) => { var t = Text(c); if (t.Length > 0) parts.Add(Class(c) + ": " + t.Replace("\r", "").Replace("\n", " ")); return true; }, IntPtr.Zero);
    return string.Join(" | ", parts);
  }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct StartupInfo {
    public int cb; public string lpReserved, lpDesktop, lpTitle; public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags; public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
  }
  [StructLayout(LayoutKind.Sequential)] struct ProcessInformation { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool DuplicateTokenEx(IntPtr token, uint access, IntPtr attributes, int level, int type, out IntPtr copy);
  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcessWithTokenW(IntPtr token, uint logonFlags, string application, string commandLine, uint flags, IntPtr environment, string directory, ref StartupInfo startup, out ProcessInformation process);
  /// Starts `commandLine` with the token of `shell` (Explorer's): unelevated, as a customer's
  /// double-click starts it.
  public static Started StartAs(int shell, string commandLine, string directory) {
    IntPtr process = OpenProcess(0x1000, false, shell), token, copy;
    if (process == IntPtr.Zero || !OpenProcessToken(process, 0x000B, out token)) throw new System.ComponentModel.Win32Exception();
    CloseHandle(process);
    if (!DuplicateTokenEx(token, 0x02000000, IntPtr.Zero, 2, 1, out copy)) throw new System.ComponentModel.Win32Exception();
    var startup = new StartupInfo(); startup.cb = Marshal.SizeOf(startup); startup.lpDesktop = "winsta0\\default";
    ProcessInformation started;
    if (!CreateProcessWithTokenW(copy, 0, null, commandLine, 0, IntPtr.Zero, directory, ref startup, out started)) throw new System.ComponentModel.Win32Exception();
    CloseHandle(started.hThread); CloseHandle(copy); CloseHandle(token);
    return new Started(started.hProcess, started.dwProcessId);
  }
  /// Clicks the dialog's button labelled `label` (its & left out), as a click does: the button's
  /// BN_CLICKED to the dialog. False where it has none.
  public static bool Press(IntPtr dialog, string label) {
    IntPtr button = IntPtr.Zero;
    EnumChildWindows(dialog, (c, l) => { if (Class(c) == "Button" && Text(c).Replace("&", "") == label) { button = c; return false; } return true; }, IntPtr.Zero);
    if (button == IntPtr.Zero) return false;
    IntPtr r;
    SendMessageTimeout(dialog, 0x0111, (IntPtr)GetDlgCtrlID(button), button, 2, 2000, out r);
    return true;
  }
}
/// A process StartAs started, as much of a Process as is used here: its handle is kept from the
/// start, so its exit code is there however soon it ends.
public class Started {
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out int code);
  readonly IntPtr handle;
  public readonly int Id;
  public Started(IntPtr handle, int id) { this.handle = handle; Id = id; }
  public bool HasExited { get { return WaitForSingleObject(handle, 0) == 0; } }
  public int ExitCode { get { int code; GetExitCodeProcess(handle, out code); return code; } }
  public void WaitForExit() { WaitForSingleObject(handle, 0xFFFFFFFF); }
}
'@

function Shot([string] $name) {
  try {
    $bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
    $bitmap = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bitmap.Size)
    $file = Join-Path $Out "$name.png"
    $bitmap.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose(); $bitmap.Dispose()
    Say "screenshot $file"
  } catch { Say "screenshot failed: $_" }
}

# Every process from the install folder, and every OneProfile.exe wherever it is (a path Windows won't give shows as "?").
function AppProcesses {
  @(Get-CimInstance Win32_Process | Where-Object {
    ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($InstDir, [StringComparison]::OrdinalIgnoreCase)) -or $_.Name -eq 'OneProfile.exe'
  })
}

# The app's main processes: OneProfile.exe with no --type= (Chromium's helpers have one).
function MainProcesses {
  @(AppProcesses | Where-Object { $_.Name -eq 'OneProfile.exe' -and $_.CommandLine -notmatch '--type=' })
}

function Describe($processes) {
  $list = @($processes | Where-Object { $_ })
  if (-not $list.Count) { return 'none' }
  ($list | ForEach-Object {
    $type = if ($_.CommandLine -match '--type=([\w-]+)') { $Matches[1] } else { 'main' }
    "$($_.ProcessId)<$($_.ParentProcessId) $type $(if ($_.ExecutablePath) { $_.ExecutablePath } else { '?' })"
  }) -join '; '
}

function Locks([string] $why) {
  if (-not $Handle) { return }
  Say "files held open in the install folder ($why):"
  $lines = & $Handle -accepteula -nobanner $InstDir 2>&1 | Where-Object { $_ -and $_ -notmatch '^No matching handles' }
  if ($lines) { $lines | ForEach-Object { Say "  $_" } } else { Say '  none' }
}

function Installed {
  if (Test-Path $AppExe) { (Get-Item $AppExe).VersionInfo.ProductVersion } else { 'none' }
}

# The installed version's entry in Settings > Apps.
function UninstallEntry {
  Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue |
    ForEach-Object { Get-ItemProperty $_.PSPath } | Where-Object { $_.DisplayName -like 'OneProfile*' } | Select-Object -First 1
}

# The old version's state that a later installer reads: Settings > Apps' entry, the install
# location electron-builder records, what opens at sign-in, and what is in the install folder.
function Leftovers([string] $when) {
  Say "left $($when):"
  Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue | ForEach-Object {
    $entry = Get-ItemProperty $_.PSPath
    if ($entry.DisplayName -like 'OneProfile*') { Say "  Settings > Apps: $($_.PSChildName) $($entry.DisplayName) $($entry.DisplayVersion): $($entry.UninstallString)" }
  }
  Get-ChildItem 'HKCU:\Software' -ErrorAction SilentlyContinue | ForEach-Object {
    $location = (Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue).InstallLocation
    if ($location -like '*prequal-checker*') { Say "  install location ($($_.PSChildName)): $location" }
  }
  $run = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue
  if ($run) { $run.PSObject.Properties | Where-Object { "$($_.Value)" -match 'OneProfile|prequal' } | ForEach-Object { Say "  opens at sign-in: $($_.Name) = $($_.Value)" } }
  foreach ($dir in $InstDir, (Join-Path $env:LOCALAPPDATA 'prequal-checker-updater')) {
    if (Test-Path $dir) { Say "  $dir`: $((Get-ChildItem -Recurse -Force $dir -File | Measure-Object).Count) files, uninstaller $(if (Test-Path (Join-Path $dir 'Uninstall OneProfile.exe')) { 'there' } else { 'not there' })" }
  }
  Say "  processes: $(Describe (AppProcesses))"
}

# Starts `file` as this script does, or with -AsCustomer as a customer does (and -Elevated, as this
# script does anyway): its process, whose exit code it keeps.
function Start-As([string] $file, [string[]] $arguments = @(), [string] $directory = '', [switch] $Elevated) {
  if (-not $AsCustomer -or $Elevated) {
    $options = @{ FilePath = $file; PassThru = $true }
    if ($arguments.Count) { $options.ArgumentList = $arguments }
    if ($directory) { $options.WorkingDirectory = $directory }
    $process = Start-Process @options
  } else {
    $session = (Get-Process -Id $PID).SessionId
    $shell = Get-Process explorer | Where-Object { $_.SessionId -eq $session } | Select-Object -First 1
    $path = (Resolve-Path $file).Path
    # A double-click's working folder is the file's own.
    return [Win]::StartAs($shell.Id, ((@("`"$path`"") + $arguments) -join ' '), $(if ($directory) { $directory } else { Split-Path $path }))
  }
  $null = $process.Handle
  $process
}

function Open-App([string[]] $arguments = @(), [switch] $Elevated) {
  $app = Get-Process -Id (Start-As $AppExe $arguments $InstDir -Elevated:$Elevated).Id
  $deadline = (Get-Date).AddSeconds(60)
  while ((Get-Date) -lt $deadline) {
    $app.Refresh()
    if ($app.HasExited -or $app.MainWindowHandle -ne 0) { break }
    Start-Sleep -Milliseconds 500
  }
  Say "opened OneProfile (pid $($app.Id)): $(if ($app.HasExited) { "ended, $($app.ExitCode)" } else { "window $($app.MainWindowHandle -ne 0)" })"
  $app
}

# Waits for `done` (a script block) to be true, answering each dialog as a customer would, for up to
# `minutes`. Every message box but a question the customer expects is a problem.
$Seen = @{}
$Shots = 0
$CannotClose = 0
function Watch([scriptblock] $done, [string] $what, [int] $minutes = 6) {
  $deadline = (Get-Date).AddMinutes($minutes)
  $last = ''
  while (-not (& $done)) {
    if ((Get-Date) -gt $deadline) {
      Shot "timeout-$($what -replace '\W', '-')"
      Problem "$what didn't end within $minutes minutes"
      return $false
    }
    $now = Describe (AppProcesses)
    if ($now -ne $last) { Say "processes: $now"; $last = $now }
    foreach ($dialog in [Win]::Dialogs()) {
      $contents = [Win]::Contents($dialog)
      $key = "$dialog $contents"
      if ($Seen.ContainsKey($key)) { continue }
      $Seen[$key] = $true
      $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$([Win]::Pid($dialog))" -ErrorAction SilentlyContinue
      Say "dialog $dialog from $($owner.Name) ($($owner.ProcessId), $($owner.CommandLine)): [$([Win]::Text($dialog))] $contents"
      # NSIS's own window, with its progress: no question. Windows' own (the runner's paging file
      # notice) are not the installer's either.
      if ($contents -match 'Show &details' -or $contents -notmatch 'Button:') { continue }
      if ($owner.ExecutablePath -like "$env:SystemRoot\*") { Say "Windows' own: left alone"; continue }
      $script:Shots++
      Shot ('dialog-{0}' -f $script:Shots)
      Say "at the dialog: $(Describe (AppProcesses))"
      # (Not $process: `done` may read the caller's.)
      foreach ($found in AppProcesses) {
        $owner = Invoke-CimMethod -InputObject $found -MethodName GetOwner -ErrorAction SilentlyContinue
        Say "  $($found.ProcessId) runs as $($owner.Domain)\$($owner.User) in session $($found.SessionId)"
      }
      Locks 'at the dialog'
      if ($contents -match 'want to uninstall') {
        Say 'a question the customer expects: OK'
        $null = [Win]::Press($dialog, 'OK')
        continue
      }
      Problem "$what showed: $($contents -replace '(Button|Static): ', '')"
      if ($contents -match 'cannot be closed') {
        $script:CannotClose++
        if ($script:CannotClose -le 2) {
          # The customer closes every OneProfile window they can find, waits, and clicks Retry.
          Get-Process OneProfile -ErrorAction SilentlyContinue | ForEach-Object { $null = $_.CloseMainWindow() }
          Start-Sleep -Seconds 5
          Say "closed OneProfile by hand ($(Describe (AppProcesses))): Retry"
          $null = [Win]::Press($dialog, 'Retry')
        } else {
          Say 'Cancel'
          $null = [Win]::Press($dialog, 'Cancel')
        }
      } elseif (-not [Win]::Press($dialog, 'OK')) {
        $null = [Win]::Press($dialog, 'Cancel')
      }
    }
    Start-Sleep -Milliseconds 250
  }
  $true
}

# Runs an installer or uninstaller as the customer does, answering its dialogs: its exit code.
function Run-Installer([string] $file, [string[]] $arguments, [string] $what) {
  $at = Get-Date
  $process = Start-As $file $arguments
  Say "$what started (pid $($process.Id)$(if ($AsCustomer) { ', unelevated' })): $file $arguments"
  $ended = Watch { $process.HasExited } $what
  if (-not $ended) { Stop-Process -Id $process.Id -Force; $process.WaitForExit() }
  Say ("{0} exited {1} after {2:N1} s; installed: {3}" -f $what, $process.ExitCode, ((Get-Date) - $at).TotalSeconds, (Installed))
  if ($ended -and $process.ExitCode -ne 0) { Problem "$what exited $($process.ExitCode)" }
}

# Process creation and exit, with command lines and exit codes, in the Security log.
& auditpol /set /subcategory:'{0CCE922B-69AE-11D9-BED3-505054503030}' /success:enable | Out-Null
& auditpol /set /subcategory:'{0CCE922C-69AE-11D9-BED3-505054503030}' /success:enable | Out-Null
New-Item -Force -Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System\Audit' | Out-Null
Set-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System\Audit' -Name ProcessCreationIncludeCmdLine_Enabled -Value 1 -Type DWord

$label = (& whoami /groups | Select-String 'Mandatory Label\\(\w+ \w+)').Matches.Groups[1].Value
Say "this PC: UAC $(if ((Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System').EnableLUA) { 'on' } else { 'off' }); this script runs at $label"
Say "old: $(if ($Old) { $Old } else { 'none' }); new: $(if ($New) { "$New ($Version)" } else { 'none' }); OneProfile $Running before; $Mode"

# 1. The old version, installed silently.
if ($Old) {
  $install = Start-Process -FilePath $Old -ArgumentList '/S' -PassThru
  $null = $install.Handle
  if (-not $install.WaitForExit(180000)) { throw 'The old installer took over 3 minutes' }
  Say "old installer exited $($install.ExitCode): $(Installed) in $InstDir"
  if ($install.ExitCode -ne 0 -or -not (Test-Path $AppExe)) { throw 'The old version did not install' }
  Start-Sleep -Seconds 2
}

# 2. OneProfile as the customer left it.
if ($Unreachable) {
  Add-Content -Path "$env:SystemRoot\System32\drivers\etc\hosts" -Value "`r`n0.0.0.0 $Unreachable # unreachable"
  & ipconfig /flushdns | Out-Null
  Say "$Unreachable is unreachable while the old version is open"
}
$apps = @()
if ($ZipCopy) {
  # A zip's copy: the app's folder as it unpacks, opened from Downloads.
  $zipDir = Join-Path $env:USERPROFILE "Downloads\OneProfile-$((Installed) -replace '\.0$', '')-win-x64"
  Copy-Item -Recurse -Path $InstDir -Destination $zipDir
  Remove-Item -Force (Join-Path $zipDir 'Uninstall OneProfile.exe')
  $zip = Start-As (Join-Path $zipDir 'OneProfile.exe') @() $zipDir
  Say "opened the zip's copy (pid $($zip.Id)) from $zipDir"
}
if ($Running -in 'once', 'twice', 'closed') { $apps += Open-App }
if ($Running -eq 'admin') { $apps += Open-App -Elevated }
if ($Running -eq 'twice') { Start-Sleep -Seconds 3; $apps += Open-App }
if ($Running -eq 'system') {
  # As a copy run as administrator is to an installer that isn't: one it may see, but neither close nor end.
  $session = (Get-Process -Id $PID).SessionId
  $said = & $Psexec -accepteula -nobanner -s -i $session -d $AppExe 2>&1
  Say "opened OneProfile as SYSTEM in session $session (psexec: $LASTEXITCODE; $($said -join ' '))"
}
if ($Running -in 'once', 'twice', 'closed', 'system', 'admin') {
  # As a customer would: it has started, and checked for updates (10 s in).
  Start-Sleep -Seconds $UseFor
  Shot '1-app-running'
}
if ($Running -eq 'closed') {
  foreach ($app in $apps) { $null = $app.CloseMainWindow() }
  $closedAt = Get-Date
  while ((AppProcesses | Where-Object { $_.ExecutablePath -like "$InstDir\*" }).Count -and ((Get-Date) - $closedAt).TotalSeconds -lt 60) { Start-Sleep -Milliseconds 200 }
  Say ("closed with its window's close button: gone after {0:N1} s" -f ((Get-Date) - $closedAt).TotalSeconds)
  # Quitting installs an update it downloaded (silently, then the update's installer ends).
  $quitAt = Get-Date
  while (@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '*\prequal-checker-updater\*' }).Count -and ((Get-Date) - $quitAt).TotalMinutes -lt 4) { Start-Sleep -Seconds 1 }
}
if ($Unreachable) {
  $hosts = "$env:SystemRoot\System32\drivers\etc\hosts"
  Set-Content -Path $hosts -Value (Get-Content $hosts | Where-Object { $_ -notmatch '# unreachable$' })
  & ipconfig /flushdns | Out-Null
}
foreach ($folder in 'prequal-checker', 'OneProfile', 'OneProfile Staging') {
  $file = Join-Path $env:APPDATA "$folder\logs\updates.log"
  if (Test-Path $file) { Get-Content $file | ForEach-Object { Say "old version's updates.log ($folder): $_" } }
}

# The customer's history before -New: its dialogs are recorded, not counted.
$History = $true
if ($Prior) {
  Leftovers 'before the earlier installer'
  Run-Installer $Prior @() 'the earlier installer'
}
if ($Uninstalled) {
  Leftovers 'before uninstalling'
  $entry = UninstallEntry
  if (-not $entry) { Say 'Settings > Apps lists no OneProfile to uninstall' }
  else {
    Say "uninstall command: $($entry.UninstallString)"
    $parts = $entry.UninstallString -split '"'
    Run-Installer $parts[1] @($parts[2].Trim() -split ' ' | Where-Object { $_ }) 'uninstalling the old version'
    $null = Watch { -not (Test-Path $AppExe) -and -not (UninstallEntry) } "uninstalling the old version's work" 1
  }
}
if ($Cleaned) {
  Leftovers 'before clearing up'
  foreach ($dir in $InstDir, (Join-Path $env:LOCALAPPDATA 'prequal-checker-updater'), (Join-Path $env:APPDATA 'OneProfile'), (Join-Path $env:APPDATA 'OneProfile Staging'), (Join-Path $env:APPDATA 'OneProfile Dev'), (Join-Path $env:APPDATA 'prequal-checker')) {
    if (-not (Test-Path $dir)) { continue }
    Remove-Item -Recurse -Force -Path $dir -ErrorAction SilentlyContinue -ErrorVariable failed
    Say "deleted $dir`: $(if (Test-Path $dir) { "$((Get-ChildItem -Recurse -Force $dir -File | Measure-Object).Count) files couldn't be ($($failed[0]))" } else { 'all of it' })"
  }
}
$History = $false
$CannotClose = 0
if ($Prior -or $Uninstalled -or $Cleaned) { Leftovers 'for the new version' }
Say "before the new version: $(Describe (AppProcesses))"
Locks 'before the new version'

# 3. The new version.
if ($New -and $Running -in 'restart', 'quit') {
  # prod's downloads are this PC, over HTTPS with a certificate Windows trusts, serving -Feed.
  $site = 'd1szvn61jilevt.cloudfront.net'
  $cert = New-SelfSignedCertificate -DnsName $site -CertStoreLocation Cert:\LocalMachine\My -NotAfter (Get-Date).AddDays(2)
  $root = New-Object System.Security.Cryptography.X509Certificates.X509Store 'Root', 'LocalMachine'
  $root.Open('ReadWrite'); $root.Add($cert); $root.Close()
  $pfx = Join-Path $env:TEMP 'feed.pfx'
  $null = Export-PfxCertificate -Cert $cert -FilePath $pfx -Password (ConvertTo-SecureString 'feed' -AsPlainText -Force)
  Add-Content -Path "$env:SystemRoot\System32\drivers\etc\hosts" -Value "`r`n127.0.0.1 $site"
  & ipconfig /flushdns | Out-Null
  $server = Join-Path $env:TEMP 'feed.js'
  Set-Content -Path $server -Value @'
const { createServer } = require("node:https");
const { createReadStream, existsSync, readFileSync, statSync, appendFileSync } = require("node:fs");
const path = require("node:path");
const [pfx, dir, log] = process.argv.slice(2);
createServer({ pfx: readFileSync(pfx), passphrase: "feed" }, (req, res) => {
  const name = decodeURIComponent(new URL(req.url, "https://x").pathname.replace(/^\/releases\//, ""));
  const file = path.join(dir, path.basename(name));
  const found = !name.includes("/") && existsSync(file);
  appendFileSync(log, `${new Date().toISOString()} ${req.method} ${req.url} ${found ? 200 : 404}\n`);
  if (!found) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-length": statSync(file).size, "content-type": file.endsWith(".yml") ? "text/yaml" : "application/octet-stream" });
  if (req.method === "HEAD") res.end(); else createReadStream(file).pipe(res);
}).listen(443, "127.0.0.1");
'@
  $feedLog = Join-Path $Out 'feed-requests.txt'
  $null = Start-Process -FilePath node -ArgumentList $server, $pfx, $Feed, $feedLog -PassThru -WindowStyle Hidden
  Start-Sleep -Seconds 2
  Say "the feed says: $(((Invoke-WebRequest "https://$site/releases/latest.yml" -UseBasicParsing).Content -split "`n")[0])"

  # The customer's copy, with Chromium's debugging port to reach its page: PQ_BACKGROUND=0 keeps it
  # a customer's launch, which takes updates.
  $env:PQ_BACKGROUND = '0'
  $null = Open-App @('--remote-debugging-port=9333')
  Remove-Item Env:\PQ_BACKGROUND
  $updatesLog = Join-Path $env:APPDATA 'OneProfile\logs\updates.log'
  if (Watch { (Test-Path $updatesLog) -and (Select-String -Path $updatesLog -Pattern "Update $Version is downloaded" -Quiet) } 'the download' 4) {
    Shot '2-update-ready'
    if ($Running -eq 'restart') {
      $call = Join-Path $env:TEMP 'restart.mjs'
      Set-Content -Path $call -Value @'
const pages = await (await fetch("http://127.0.0.1:9333/json/list")).json();
const page = pages.find((p) => p.type === "page" && p.url.includes("renderer/index.html"));
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => socket.addEventListener("open", resolve));
socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: "window.api.installUpdate()", awaitPromise: true, returnByValue: true } }));
const reply = await new Promise((resolve) => socket.addEventListener("message", (m) => resolve(JSON.parse(m.data))));
console.log(JSON.stringify(reply.result?.result?.value ?? reply.result ?? reply));
process.exit(0);
'@
      Say "Restart to update: $(& node $call)"
    } else {
      Get-Process OneProfile -ErrorAction SilentlyContinue | ForEach-Object { $null = $_.CloseMainWindow() }
      Say 'closed its window: quitting installs the update'
    }
    $updatedAt = Get-Date
    $updater = { @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '*\prequal-checker-updater\*' }).Count -eq 0 }
    $null = Watch { ((Get-Date) - $updatedAt).TotalSeconds -gt 3 -and (& $updater) -and (Installed) -like "$Version*" -and ($Running -eq 'quit' -or (MainProcesses).Count -ge 1) } 'the update'
    Say ("after {0:N1} s: {1} installed; running: {2}" -f ((Get-Date) - $updatedAt).TotalSeconds, (Installed), (Describe (MainProcesses)))
    if ($Running -eq 'restart' -and -not (MainProcesses).Count) { Problem "OneProfile didn't open again after its update" }
  }
  Get-Content $feedLog -ErrorAction SilentlyContinue | ForEach-Object { Say "feed: $_" }
} elseif ($New) {
  Run-Installer $New $(if ($Mode -eq 'silent') { @('/S') } else { @() }) 'the new installer'
}
Start-Sleep -Seconds 3
Shot '3-after'
$left = Installed
Say "installed: $left; $(Describe (AppProcesses))"
Locks 'after the new version'
if ($New -and $left -notlike "$Version*") { Problem "$left is installed, not $Version" }

# 4. Opened again, as from the Start menu, while a copy is open.
if ($SingleCopy) {
  if (-not (MainProcesses).Count) { $null = Open-App; Start-Sleep -Seconds 10 }
  $first = (MainProcesses)[0]
  $again = Start-Process -FilePath $AppExe -PassThru -WorkingDirectory $InstDir
  $null = $again.Handle
  if (-not $again.WaitForExit(30000)) { Problem 'a second launch was still running after 30 s'; Stop-Process -Id $again.Id -Force }
  else { Say "a second launch ended $($again.ExitCode)"; if ($again.ExitCode -ne 0) { Problem "a second launch ended $($again.ExitCode)" } }
  Start-Sleep -Seconds 2
  $mains = MainProcesses
  if ($mains.Count -ne 1) { Problem "$($mains.Count) copies run after a second launch: $(Describe $mains)" }
  $front = Get-CimInstance Win32_Process -Filter "ProcessId=$([Win]::Pid([Win]::GetForegroundWindow()))" -ErrorAction SilentlyContinue
  Say "in front: $($front.Name) ($($front.ProcessId)); the open copy is $($first.ProcessId)"
  if ($front.ProcessId -ne $first.ProcessId) { Problem "the open copy's window isn't in front after a second launch: $($front.Name) is" }
  Shot '4-second-launch'
}

# 5. What another program on this PC could make of the installed app, then a script's run.
if ($Scripted) {
  $marker = Join-Path $env:TEMP 'oneprofile-ran-node.txt'
  $require = Join-Path $env:TEMP 'oneprofile-node-options.js'
  $write = "require('fs').writeFileSync('$($marker -replace '\\', '/')', process.argv0)"
  Set-Content -Path $require -Value $write
  foreach ($try in @(
      @{ what = 'as Node (ELECTRON_RUN_AS_NODE=1)'; name = 'ELECTRON_RUN_AS_NODE'; value = '1'; arguments = "-e `"$write`"" },
      @{ what = 'with NODE_OPTIONS=--require'; name = 'NODE_OPTIONS'; value = "--require `"$require`""; arguments = '' },
      @{ what = 'with --inspect'; name = ''; value = ''; arguments = '--inspect=9229' })) {
    Remove-Item -Force $marker -ErrorAction SilentlyContinue
    if ($try.name) { Set-Item -Path "Env:\$($try.name)" -Value $try.value }
    $options = @{ FilePath = $AppExe; PassThru = $true; WorkingDirectory = $InstDir }
    if ($try.arguments) { $options.ArgumentList = $try.arguments }
    $run = Start-Process @options
    if ($try.name) { Remove-Item -Path "Env:\$($try.name)" }
    Start-Sleep -Seconds 15
    $listening = @(Get-NetTCPConnection -LocalPort 9229 -State Listen -ErrorAction SilentlyContinue)
    $ran = Test-Path $marker
    $run.Refresh()
    Say "opened $($try.what): $(if ($run.HasExited) { "ended, $($run.ExitCode)" } else { 'running' }); ran Node's code: $(if ($ran) { Get-Content $marker } else { 'no' }); a debugger on 9229: $(if ($listening.Count) { 'yes' } else { 'no' })"
    if ($ran) { Problem "OneProfile ran Node's code $($try.what)" }
    if ($listening.Count) { Problem "OneProfile listened for a debugger $($try.what)" }
    MainProcesses | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    $null = Watch { -not (AppProcesses).Count } "closing OneProfile opened $($try.what)" 1
  }
  Remove-Item -Force $marker, $require -ErrorAction SilentlyContinue

  # A script's run: --snapshot, its screens, from a run folder of its own in the temp folder,
  # which a process it leaves removes once it has ended (src/main/isolated.ts).
  $shots = Join-Path (Resolve-Path $Out).Path 'snapshot'
  $folders = { @(Get-ChildItem $env:TEMP -Directory -Filter 'prequal-snapshot-*' -ErrorAction SilentlyContinue | Where-Object { $_.CreationTime -gt $Began }) }
  $run = Start-Process -FilePath $AppExe -ArgumentList "--snapshot `"$shots`"" -PassThru -WorkingDirectory $InstDir
  $null = $run.Handle
  if (-not $run.WaitForExit(480000)) { Problem 'a --snapshot run was still running after 8 minutes'; Stop-Process -Id $run.Id -Force }
  else {
    $pngs = @(Get-ChildItem $shots -Filter '*.png' -ErrorAction SilentlyContinue)
    Say "a --snapshot run ended $($run.ExitCode), with $($pngs.Count) screenshots; its run folder: $((& $folders | ForEach-Object Name) -join ', ')"
    if ($run.ExitCode -ne 0) { Problem "a --snapshot run ended $($run.ExitCode)" }
    if ($pngs.Count -lt 10) { Problem "a --snapshot run took $($pngs.Count) screenshots" }
    if (Watch { -not (& $folders).Count -and -not (AppProcesses).Count } 'removing the run folder' 1) { Say 'its run folder is gone, and no copy of OneProfile runs' }
    else { Say "left: $((& $folders | ForEach-Object FullName) -join ', '); running: $(Describe (AppProcesses))" }
  }
}

# 6. Uninstalled, as Settings > Apps does: its uninstall command, its question answered.
if ($Uninstall) {
  $entry = UninstallEntry
  if (-not $entry) { Problem 'Settings > Apps lists no OneProfile to uninstall' }
  else {
    Say "uninstall command: $($entry.UninstallString)"
    $parts = $entry.UninstallString -split '"'
    Run-Installer $parts[1] @($parts[2].Trim() -split ' ' | Where-Object { $_ }) 'the uninstaller'
    # It starts again from a copy of itself in the temp folder, which does the work.
    $null = Watch { -not (Test-Path $AppExe) -and -not (UninstallEntry) } 'uninstalling' 2
    Say "after uninstalling: $(if (Test-Path $InstDir) { "$((Get-ChildItem -Recurse $InstDir | Measure-Object).Count) files left in" } else { 'no' }) install folder; Settings lists $(if (UninstallEntry) { (UninstallEntry).DisplayName } else { 'none' })"
  }
}

# 7. What ran, with its exit code, from the Security log.
Start-Sleep -Seconds 2
$events = Get-WinEvent -FilterHashtable @{ LogName = 'Security'; Id = 4688, 4689; StartTime = $Began } -ErrorAction SilentlyContinue | Sort-Object TimeCreated
$interesting = 'OneProfile|Uninstall|uninstaller|Un_|powershell|taskkill|tasklist|cmd\.exe|\\Temp\\|prequal-checker'
foreach ($record in $events) {
  $data = @{}
  foreach ($item in ([xml]$record.ToXml()).Event.EventData.Data) { $data[$item.Name] = $item.'#text' }
  if ($record.Id -eq 4688) {
    if ("$($data.NewProcessName) $($data.ParentProcessName)" -notmatch $interesting) { continue }
    Add-Content -Path (Join-Path $Out 'processes.txt') -Value ('{0:HH:mm:ss.fff} start {1} {2} <- {3}: {4}' -f $record.TimeCreated, [Convert]::ToInt32($data.NewProcessId, 16), $data.NewProcessName, $data.ParentProcessName, $data.CommandLine)
  } else {
    if ($data.ProcessName -notmatch $interesting) { continue }
    Add-Content -Path (Join-Path $Out 'processes.txt') -Value ('{0:HH:mm:ss.fff} exit  {1} {2}: {3}' -f $record.TimeCreated, [Convert]::ToInt32($data.ProcessId, 16), $data.ProcessName, $data.Status)
  }
}
# The app's own logs (updates, errors), and the installer's own log (from 1.2.9).
$logs = Join-Path $env:APPDATA 'OneProfile\logs'
if (Test-Path $logs) { Copy-Item -Recurse -Path $logs -Destination (Join-Path $Out 'app-logs') }
$installLog = Join-Path $env:LOCALAPPDATA 'OneProfile\install.log'
if (Test-Path $installLog) {
  Copy-Item -Path $installLog -Destination (Join-Path $Out 'install.log')
  Say 'the installer wrote install.log:'
  Get-Content $installLog | ForEach-Object { Say "  $_" }
}
if ($ExpectLog) {
  if (-not (Test-Path $installLog)) { Problem "the installer wrote no install.log" }
  elseif (-not (Select-String -Path $installLog -SimpleMatch -Pattern $ExpectLog -Quiet)) { Problem "install.log doesn't hold `"$ExpectLog`"" }
  else { Say "install.log holds `"$ExpectLog`"" }
}

$before = @{ none = 'over a OneProfile never opened'; once = 'over an open OneProfile'; twice = 'over two open copies'; closed = 'over a OneProfile just closed'; restart = "by the app's Restart to update"; quit = 'by the app quitting'; system = 'over a OneProfile run as SYSTEM'; admin = 'over a OneProfile run as administrator' }
$did = if ($New) { "$Version $(if ($Old) { $before[$Running] } else { 'on a PC without it' })" } else { 'the old version' }
$steps = @($(if ($Prior) { 'an earlier installer run' }), $(if ($Uninstalled) { 'uninstalled' }), $(if ($Cleaned) { 'its leftovers deleted' }) | Where-Object { $_ })
if ($steps.Count) { $did += " ($($steps -join ', ')$(if ($Earlier.Count) { ": $($Earlier -join '; ')" }))" }
$summary = if ($Problems.Count) { "FAILED: $did`: $($Problems -join '; ')" } else { "OK: $did$(if ($SingleCopy) { ', one copy at a time' })$(if ($Scripted) { ', refusing Node and a debugger, its run folder removed' })$(if ($Uninstall) { ', then uninstalled' }), with no dialog, in $([int]((Get-Date) - $Began).TotalSeconds) s" }
Say $summary
Set-Content -Path (Join-Path $Out 'summary.txt') -Value $summary
if ($ExpectClean -and $Problems.Count) { exit 1 }
exit 0
