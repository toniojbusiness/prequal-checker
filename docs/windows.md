# OneProfile on Windows

The app runs on Windows 10 and 11 (64-bit) as it does on macOS. What is different there:

- **Your profiles are encrypted with Windows' own key** (DPAPI, tied to your Windows account),
  as the Mac's are with a Keychain key. So the encrypted files can't move from a Mac to a PC: on
  Windows you add your profiles again and connect Gmail again. The app keeps its files in
  `%APPDATA%\prequal-checker` (on the Mac, `~/Library/Application Support/prequal-checker`), the
  folder of the app's earlier name, Prequal Checker, so the renamed app keeps what it had.
- **Site progress starts over** on a new computer: each profile's `site-ledger.json` there is
  new. It holds no secrets, so to carry one profile's progress over, copy the Mac's
  `profiles/<id>/site-ledger.json` into the Windows profile's folder (the one folder in
  `%APPDATA%\prequal-checker\profiles\` once you have added that profile) while the app is closed.
- **A run that needs you** flashes the app's taskbar button and shows a notification (the Mac
  bounces its Dock icon). Notifications show for the installed app and for `npm start`; the zip's
  copy flashes its taskbar button only.
- **Shortcuts use Ctrl** where the Mac's use Cmd: Ctrl+F finds a site, Ctrl+Enter continues a run.
- **The spool runner** (`--yolo-spool`) and its `--spool-guard` are for the Mac that runs
  firstmate: on Windows nothing can ask it to stop gently (Windows has no SIGTERM), so stopping it
  ends its running jobs at once.

## Building the Windows app

On a Mac or a PC, from the checkout:

```sh
npm install
npm run dist:win
```

This builds `release/OneProfile-<version>-win-x64.zip`, a folder that runs as it is, and
`release/OneProfile-<version>-win-x64.exe`, an installer that puts the app in your user's
programs and adds it to the Start menu. Neither is code-signed, so Windows SmartScreen asks first:
click **More info**, then **Run anyway**. These are for trying the app on a PC: they don't check
for updates.

## Installing a release, and its updates

Releases for customers are published with `npm run release` (deployment.md, "Publishing a
release"), and downloaded from the environment's CloudFront address:
`<DownloadsUrl>/releases/OneProfile-latest-win-x64.exe` always holds the newest installer.

1. Download it. The browser may say the file isn't commonly downloaded: choose **Keep**.
2. Run it. As it isn't code-signed, SmartScreen shows "Windows protected your PC": click
   **More info**, then **Run anyway**. It installs for your user alone, with no administrator
   rights, into `%LOCALAPPDATA%\Programs\prequal-checker`, and opens OneProfile.
3. From then on the app checks for a new version as it starts and every 4 hours, and downloads it
   in the background. When one is ready, the sidebar's top says **OneProfile <version> is ready
   to install** with **Restart to update**: the app closes, installs it and opens again, with
   your profiles and site outcomes as they were. While a run goes on the button waits for it to
   end, so no sign-up is cut short; **Later** hides it until the next start, and quitting the app
   installs the update anyway. SmartScreen doesn't ask again for an update.

The zip's copy shows **A new version is available** with **Download** (the installer) instead,
as it can't replace itself. Offline, the app goes on as it is and checks again later; each check
is logged in `%APPDATA%\prequal-checker\logs\updates.log`.

## First run on a Windows PC

1. Install Node.js 22 or newer (the LTS installer from <https://nodejs.org>), with its defaults.
   Install Git for Windows too if you will copy the code with `git clone`.
2. Get the code: `git clone` this repository, or copy the checkout's folder, without its
   `node_modules`, `dist` and `release` folders. Open **Command Prompt** or **PowerShell** in it.
3. Run `npm install`. It downloads Electron the first time the app starts.
4. Run `npm start`. The app opens in front, with a taskbar button. Or, instead of steps 1 to 4,
   run the installer from `npm run dist:win` (or unzip the zip and run `OneProfile.exe`).
5. Add your profile (the profile card), and a second one if you use two.
6. Connect Gmail: save your Google OAuth client ID and secret, click **Connect**, and finish the
   sign-in in the browser that opens. The app shows the connected address. If Windows Firewall
   asks about OneProfile, **Cancel** is fine: the sign-in only uses this computer's own
   address (127.0.0.1).
7. One test-mode run: close the app, then start it with `npm start -- --test-mode` (the installed
   app: `"%LOCALAPPDATA%\Programs\prequal-checker\OneProfile.exe" --test-mode`). Run one
   sign-up from the list: it fills the form and stops on the create button, making no account.
   Then a YOLO run of two or three sign-ups with **Sites at once** set to 2: each runs in a hidden
   window, and the sidebar shows how each ended.
8. While a run goes on, put another window over the app: the run keeps going. Click into another
   app while a run waits on you: the taskbar button flashes.
9. Quit the app (File > Exit, or close its window) and start it again: your profiles, Gmail
   connection and site outcomes are still there.

If anything there goes wrong, the Command Prompt window that ran `npm start` shows why.
