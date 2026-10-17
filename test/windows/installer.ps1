<#
Installs OneProfile on this PC as a customer does, leaves it running as they would, then runs a
newer installer over it and records what happened: every dialog the installers showed (its text,
a screenshot, which process showed it), the processes from the install folder, who held its files
open, each installer's and uninstaller's exit code, and the version left installed. Run by
.github/workflows/windows-installer.yml on a Windows runner (an administrator: it turns on process
auditing), never on a customer's PC.

  installer.ps1 -Old <installer> -New <installer> -Version <new's version> -Out <folder>
                [-Running none|once|twice|closed] [-Mode interactive|silent] [-Handle <handle64.exe>]
                [-ExpectClean]

-Running   How OneProfile is left before the new installer runs: not opened, opened once (from the
           Start menu), opened twice (no single-instance lock up to 1.2.6), or opened and then
           closed with its window's close button just before.
-Mode      interactive: the installer run as a customer runs it, answering its dialogs as they
           would (OK to close the app; Retry after closing it by hand, twice, then Cancel).
           silent: /S, as the app's own update runs it.
-ExpectClean  Fails unless the new installer exits 0 with no dialog and leaves its version installed.
#>
param(
  [Parameter(Mandatory)] [string] $Old,
  [Parameter(Mandatory)] [string] $New,
  [Parameter(Mandatory)] [string] $Version,
  [Parameter(Mandatory)] [string] $Out,
  [ValidateSet('none', 'once', 'twice', 'closed')] [string] $Running = 'once',
  [ValidateSet('interactive', 'silent')] [string] $Mode = 'interactive',
  [string] $Handle = '',
  [switch] $ExpectClean
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$InstDir = Join-Path $env:LOCALAPPDATA 'Programs\prequal-checker'
$AppExe = Join-Path $InstDir 'OneProfile.exe'
$Log = Join-Path $Out 'log.txt'
$Started = Get-Date

function Say([string] $line) {
  $stamped = '{0:HH:mm:ss.fff} {1}' -f (Get-Date), $line
  Write-Host $stamped
  Add-Content -Path $Log -Value $stamped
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
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint flags, uint ms, out IntPtr result);
  public static string Text(IntPtr h) { var s = new StringBuilder(4096); GetWindowText(h, s, s.Capacity); return s.ToString(); }
  public static string Class(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, s.Capacity); return s.ToString(); }
  public static uint Pid(IntPtr h) { uint pid; GetWindowThreadProcessId(h, out pid); return pid; }
  /// Every visible dialog-class top-level window: message boxes, and NSIS's own windows.
  public static List<IntPtr> Dialogs() {
    var found = new List<IntPtr>();
    EnumWindows((h, l) => { if (IsWindowVisible(h) && Class(h) == "#32770") found.Add(h); return true; }, IntPtr.Zero);
    return found;
  }
  /// A dialog's texts and buttons, in order.
  public static string Contents(IntPtr dialog) {
    var parts = new List<string>();
    EnumChildWindows(dialog, (c, l) => { var t = Text(c); if (t.Length > 0) parts.Add(Class(c) + ": " + t.Replace("\r", "").Replace("\n", " ")); return true; }, IntPtr.Zero);
    return string.Join(" | ", parts);
  }
  /// Presses a message box's button (IDOK 1, IDCANCEL 2, IDRETRY 4) as a click does.
  public static void Press(IntPtr dialog, int id) { IntPtr r; SendMessageTimeout(dialog, 0x0111, (IntPtr)id, IntPtr.Zero, 2, 2000, out r); }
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
  Get-CimInstance Win32_Process | Where-Object {
    ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($InstDir, [StringComparison]::OrdinalIgnoreCase)) -or $_.Name -eq 'OneProfile.exe'
  }
}

function Describe($processes) {
  $list = @($processes)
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

# Process creation and exit, with command lines and exit codes, in the Security log.
& auditpol /set /subcategory:'{0CCE922B-69AE-11D9-BED3-505054503030}' /success:enable | Out-Null
& auditpol /set /subcategory:'{0CCE922C-69AE-11D9-BED3-505054503030}' /success:enable | Out-Null
New-Item -Force -Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System\Audit' | Out-Null
Set-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System\Audit' -Name ProcessCreationIncludeCmdLine_Enabled -Value 1 -Type DWord

Say "Old: $Old; new: $New; OneProfile $Running before; the new installer $Mode"
Say "PowerShell available to the installer: $((Get-Command Get-CimInstance -ErrorAction SilentlyContinue) -ne $null), execution policy $(Get-ExecutionPolicy)"

# 1. The old version, installed silently.
$install = Start-Process -FilePath $Old -ArgumentList '/S' -PassThru
$null = $install.Handle
if (-not $install.WaitForExit(180000)) { throw 'The old installer took over 3 minutes' }
Say "old installer exited $($install.ExitCode): $(Installed) installed in $InstDir"
if ($install.ExitCode -ne 0 -or -not (Test-Path $AppExe)) { throw 'The old version did not install' }
Start-Sleep -Seconds 2
# Anything it left running (a silent install opens nothing).
Get-Process OneProfile -ErrorAction SilentlyContinue | Stop-Process -Force

# 2. OneProfile as the customer left it.
function Open-App {
  $app = Start-Process -FilePath $AppExe -PassThru -WorkingDirectory $InstDir
  $deadline = (Get-Date).AddSeconds(60)
  while ((Get-Date) -lt $deadline) {
    $app.Refresh()
    if ($app.MainWindowHandle -ne 0) { break }
    Start-Sleep -Milliseconds 500
  }
  Say "opened OneProfile (pid $($app.Id)), window: $($app.MainWindowHandle -ne 0)"
  $app
}
$apps = @()
if ($Running -ne 'none') { $apps += Open-App }
if ($Running -eq 'twice') { Start-Sleep -Seconds 3; $apps += Open-App }
if ($Running -ne 'none') {
  # As a customer would: it has started, signed out, and checked for updates (10 s in).
  Start-Sleep -Seconds 20
  Shot '1-app-running'
}
if ($Running -eq 'closed') {
  foreach ($app in $apps) { $null = $app.CloseMainWindow() }
  $closedAt = Get-Date
  while (@(AppProcesses).Count -and ((Get-Date) - $closedAt).TotalSeconds -lt 60) { Start-Sleep -Milliseconds 200 }
  Say ("closed with its window's close button: gone after {0:N1} s" -f ((Get-Date) - $closedAt).TotalSeconds)
}
Say "before the new installer: $(Describe (AppProcesses))"
Locks 'before the new installer'

# 3. The new installer, its dialogs answered as a customer would.
$arguments = if ($Mode -eq 'silent') { @('/S') } else { @() }
$runAt = Get-Date
$installer = if ($arguments.Count) { Start-Process -FilePath $New -ArgumentList $arguments -PassThru } else { Start-Process -FilePath $New -PassThru }
$null = $installer.Handle
Say "new installer started (pid $($installer.Id))"
$seen = @{}
$dialogs = New-Object System.Collections.Generic.List[string]
$cannotClose = 0
$lastProcesses = ''
$deadline = $runAt.AddMinutes(6)
while (-not $installer.HasExited -and (Get-Date) -lt $deadline) {
  $now = Describe (AppProcesses)
  if ($now -ne $lastProcesses) { Say "processes: $now"; $lastProcesses = $now }
  foreach ($dialog in [Win]::Dialogs()) {
    $contents = [Win]::Contents($dialog)
    $key = "$dialog $contents"
    if ($seen.ContainsKey($key)) { continue }
    $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$([Win]::Pid($dialog))" -ErrorAction SilentlyContinue
    Say "dialog $dialog from $($owner.Name) ($($owner.ProcessId), $($owner.CommandLine)): [$([Win]::Text($dialog))] $contents"
    if ($contents -notmatch 'Button:') { $seen[$key] = $true; continue }
    $seen[$key] = $true
    $dialogs.Add($contents)
    $index = $dialogs.Count
    Shot "2-dialog-$index"
    Say "at the dialog: $(Describe (AppProcesses))"
    Locks "at dialog $index"
    if ($contents -match 'cannot be closed') {
      $cannotClose++
      if ($cannotClose -le 2) {
        # The customer closes every OneProfile window they can find, waits, and clicks Retry.
        Get-Process OneProfile -ErrorAction SilentlyContinue | ForEach-Object { $null = $_.CloseMainWindow() }
        Start-Sleep -Seconds 5
        Say "closed OneProfile by hand ($(Describe (AppProcesses))): Retry"
        [Win]::Press($dialog, 4)
      } else {
        Say 'Cancel'
        [Win]::Press($dialog, 2)
      }
    } else {
      Say 'OK'
      [Win]::Press($dialog, 1)
    }
  }
  Start-Sleep -Milliseconds 250
}
if (-not $installer.HasExited) {
  Shot '3-timeout'
  Say 'the new installer was still running after 6 minutes: stopped'
  Stop-Process -Id $installer.Id -Force
}
$installer.WaitForExit()
$exit = $installer.ExitCode
$seconds = ((Get-Date) - $runAt).TotalSeconds
Start-Sleep -Seconds 3
Shot '4-after'
$left = Installed
Say ("new installer exited {0} after {1:N1} s, with {2} dialog(s); installed: {3}" -f $exit, $seconds, $dialogs.Count, $left)
Say "after: $(Describe (AppProcesses))"
Locks 'after the new installer'

# 4. What ran, with its exit code, from the Security log.
Start-Sleep -Seconds 2
$events = Get-WinEvent -FilterHashtable @{ LogName = 'Security'; Id = 4688, 4689; StartTime = $runAt.AddSeconds(-1) } -ErrorAction SilentlyContinue | Sort-Object TimeCreated
$interesting = 'OneProfile|Uninstall|old-uninstaller|powershell|taskkill|tasklist|cmd\.exe|ns[A-Za-z0-9]+\.tmp'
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
# The app's own logs (updates, errors).
$logs = Join-Path $env:APPDATA 'OneProfile\logs'
if (Test-Path $logs) { Copy-Item -Recurse -Path $logs -Destination (Join-Path $Out 'app-logs') }

$problems = @()
if ($exit -ne 0) { $problems += "the new installer exited $exit" }
if ($dialogs.Count) { $problems += "it showed $($dialogs.Count) dialog(s): $($dialogs -join ' / ')" }
if ($left -notlike "$Version*") { $problems += "$left is installed, not $Version" }
$summary = if ($problems.Count) { "FAILED: $($problems -join '; ')" } else { "OK: $Version installed over $Running OneProfile, with no dialog, in $([int]$seconds) s" }
Say $summary
Set-Content -Path (Join-Path $Out 'summary.txt') -Value $summary
if ($ExpectClean -and $problems.Count) { exit 1 }
exit 0
