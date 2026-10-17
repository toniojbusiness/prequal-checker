<#
Installs OneProfile on this PC as a customer does, leaves it as they would, then installs a newer
version over it, and records what happened: every dialog the installers showed (its text, a
screenshot, which process showed it), the processes from the install folder, who held its files
open, each installer's and uninstaller's exit code, and the version left installed. Run by
.github/workflows/windows-installer.yml on a Windows runner (an administrator: it turns on process
auditing, and can stand in for the downloads' CloudFront), never on a customer's PC.

  installer.ps1 -Out <folder> [-Old <installer>] [-New <installer> -Version <its version>]
                [-Running none|once|twice|closed|restart|quit -Feed <folder>] [-Mode interactive|silent]
                [-SingleCopy] [-Uninstall] [-Handle <handle64.exe>] [-ExpectClean]

-Old       The version installed first, silently; none for a fresh install.
-New       The installer run over it.
-Running   How OneProfile is left before -New runs: not opened, opened once (from the Start menu),
           opened twice (1.2.6 and older run a copy each time), or opened and then closed with its
           window's close button just before. restart and quit: no installer is run by hand: the
           app finds -New in its update feed, which this PC serves from -Feed in prod's
           CloudFront's name, downloads it, and installs it as its Restart to update button does
           (what the button calls: it shows once signed in), or as it quits.
-Mode      interactive: the installer run as a customer runs it, answering its dialogs as they
           would (OK to close the app; Retry after closing it by hand, twice, then Cancel).
           silent: /S, as the app's own update runs it.
-SingleCopy  Then opens the installed app again, as from the Start menu: it must come to the front
           of the copy already open, and end.
-Uninstall Then uninstalls it, as Settings > Apps does.
-ExpectClean  Fails unless every installer and uninstaller ended well, with no dialog but their
           own questions, leaving -Version installed (or nothing, after -Uninstall).
#>
param(
  [Parameter(Mandatory)] [string] $Out,
  [string] $Old = '',
  [string] $New = '',
  [string] $Version = '',
  [ValidateSet('none', 'once', 'twice', 'closed', 'restart', 'quit')] [string] $Running = 'none',
  [string] $Feed = '',
  [ValidateSet('interactive', 'silent')] [string] $Mode = 'interactive',
  [switch] $SingleCopy,
  [switch] $Uninstall,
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

function Say([string] $line) {
  $stamped = '{0:HH:mm:ss.fff} {1}' -f (Get-Date), $line
  Write-Host $stamped
  Add-Content -Path $Log -Value $stamped
}

function Problem([string] $what) {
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

function Open-App([string[]] $arguments = @()) {
  $app = if ($arguments.Count) { Start-Process -FilePath $AppExe -ArgumentList $arguments -PassThru -WorkingDirectory $InstDir } else { Start-Process -FilePath $AppExe -PassThru -WorkingDirectory $InstDir }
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
  $process = if ($arguments.Count) { Start-Process -FilePath $file -ArgumentList $arguments -PassThru } else { Start-Process -FilePath $file -PassThru }
  $null = $process.Handle
  Say "$what started (pid $($process.Id)): $file $arguments"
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
$apps = @()
if ($Running -in 'once', 'twice', 'closed') { $apps += Open-App }
if ($Running -eq 'twice') { Start-Sleep -Seconds 3; $apps += Open-App }
if ($Running -in 'once', 'twice', 'closed') {
  # As a customer would: it has started, and checked for updates (10 s in).
  Start-Sleep -Seconds 20
  Shot '1-app-running'
}
if ($Running -eq 'closed') {
  foreach ($app in $apps) { $null = $app.CloseMainWindow() }
  $closedAt = Get-Date
  while ((AppProcesses).Count -and ((Get-Date) - $closedAt).TotalSeconds -lt 60) { Start-Sleep -Milliseconds 200 }
  Say ("closed with its window's close button: gone after {0:N1} s" -f ((Get-Date) - $closedAt).TotalSeconds)
}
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

# 5. Uninstalled, as Settings > Apps does: its uninstall command, its question answered.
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

# 6. What ran, with its exit code, from the Security log.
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
# The app's own logs (updates, errors).
$logs = Join-Path $env:APPDATA 'OneProfile\logs'
if (Test-Path $logs) { Copy-Item -Recurse -Path $logs -Destination (Join-Path $Out 'app-logs') }

$before = @{ none = 'over a OneProfile never opened'; once = 'over an open OneProfile'; twice = 'over two open copies'; closed = 'over a OneProfile just closed'; restart = "by the app's Restart to update"; quit = 'by the app quitting' }
$did = if ($New) { "$Version $(if ($Old) { $before[$Running] } else { 'on a PC without it' })" } else { 'the old version' }
$summary = if ($Problems.Count) { "FAILED: $($Problems -join '; ')" } else { "OK: $did$(if ($SingleCopy) { ', one copy at a time' })$(if ($Uninstall) { ', then uninstalled' }), with no dialog, in $([int]((Get-Date) - $Began).TotalSeconds) s" }
Say $summary
Set-Content -Path (Join-Path $Out 'summary.txt') -Value $summary
if ($ExpectClean -and $Problems.Count) { exit 1 }
exit 0
