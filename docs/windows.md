# OneProfile on Windows

The app runs on Windows 10 and 11 (64-bit) as it does on macOS. What is different there:

- **Your profiles are encrypted with Windows' own key** (DPAPI, tied to your Windows account),
  as the Mac's are with a Keychain key. So the encrypted files can't be copied from a Mac to a PC:
  export your profiles on the Mac and import the file on Windows ([moving-computers.md](moving-computers.md)),
  then connect Gmail again. The app keeps its files in
  `%APPDATA%\OneProfile` (on the Mac, `~/Library/Application Support/OneProfile`); a build for
  staging or dev in `OneProfile Staging` or `OneProfile Dev` beside it. Versions up to 1.2.4 kept
  them in `prequal-checker`, the folder of the app's earlier name, which the first start of a later
  one copies where only that environment was signed in there (`src/main/dataFolder.ts`).
- **Site progress comes over in the move file** with each profile: which sites have accounts,
  are done or were left out. A profile added on Windows by hand starts it over.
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
for updates. Build the installer on the PC: one built on a Mac installs, but the uninstaller it
leaves fails Windows' integrity check (electron-builder #10258), so Settings can't remove it (the
next installer built on Windows replaces that uninstaller, as below).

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
is logged in `%APPDATA%\OneProfile\logs\updates.log`.

**Installing over an open OneProfile** (`build/installer.nsh`). The installer, an update's or one
run by hand, closes OneProfile itself: each copy from the install folder is closed as its window's
close button does and given 20 s to quit as it does (stopping a run, giving up the account's
session), then whatever is left is ended, for up to a minute in all; only then does it say
"OneProfile cannot be closed", naming the program still running and where its log is, and asks to
close it by hand. From 1.2.9 the installer and uninstaller write what they found and did -
the version that ran, every OneProfile process they saw and whether each could be ended, and the
installed version they replaced - to `%LOCALAPPDATA%\OneProfile\install.log` (which the box names),
so a customer who is stuck can send it and the cause is named without another round. Opening
OneProfile while it is open brings its window to the front rather than starting a second copy (from
the Start menu, a shortcut or the login item; command-line runs and scripts' launches still run as
many copies as they start).

Up to 1.2.6, installing over an installed version said "OneProfile cannot be closed" and then
"Failed to uninstall old application files. Please try running the installer again.: 2" whatever
the customer did, even with OneProfile never opened: the installer first runs the uninstaller the
installed version left, and those versions were built on a Mac, whose electron-builder writes one
that fails NSIS's integrity check and can't start (electron-builder #10258; Settings can't
uninstall them either, saying the installer is corrupted). From 1.2.7 the installer puts its own
uninstaller in that one's place first, so it installs over any version, and releases are built on
Windows (deployment.md, section 12). A customer stuck on that message runs the newest installer.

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

## Testing a release on a Windows PC: a checklist

Step by step, for checking a release the way a customer gets it: the installer from an
environment's downloads address, signed in to that environment. Use staging once it is released
(deployment.md, "Launch checklist"), dev until then. Tick each line; anything that looks or reads
wrong, even a misaligned button, is worth a note with a screenshot.

**Before you start**, on the Mac, with the deployer's credentials (deployment.md, section 3):

- [ ] The environment's download link: `<DownloadsUrl>/releases/OneProfile-latest-win-x64.exe`
      (`DownloadsUrl` is the environment's entry in `config/backend.json`; dev's is
      `https://ds8hgu56nq2pu.cloudfront.net`).
- [ ] Two accounts, each a Gmail address you can read (`you+pc1@gmail.com` works: Gmail delivers
      plus-addresses to your inbox), for a forgotten password's code, the one email OneProfile
      sends but a changed email's code. The first is the owner's, unrestricted and never billed, for the device and session
      steps; the second an ordinary one, for the checkout.

- [ ] The Mac has the same release installed (the `.dmg` beside the `.exe`), for the session step.

**Install**

1. [ ] On the PC, open the download link in Edge or Chrome. If the browser says the file "isn't
       commonly downloaded", open the download's **...** menu and choose **Keep** (Edge: **Keep
       anyway** under **Show more**).
2. [ ] Run `OneProfile-latest-win-x64.exe`. Windows shows "Windows protected your PC", as the app
       isn't code-signed (the unknown developer): click **More info**, check the app is
       OneProfile, then **Run anyway**. It installs for your Windows user alone, asking for no
       administrator rights, and opens OneProfile. It is in the Start menu as OneProfile.
3. [ ] The window opens in front, fits the screen, and shows the sign-in screen alone.
       If Windows Firewall asks about OneProfile at any point, **Cancel** is fine.

**Sign in, and add this computer**

4. [ ] **Create account** on the sign-in screen with the owner's address (or **Sign in** if it has
       one: the owner's own account is made with `owner --invite`, which prints a temporary
       password that the first sign-in replaces with your own). It signs in at once: no code is
       emailed. A mistyped address (`you@gmail.con`) is refused first, saying its domain doesn't
       take email.
5. [ ] Tick the box agreeing to the Terms of Service and Privacy Policy; both links open readable
       pages in the browser.
6. [ ] The app opens, its Account card showing this computer on your account at once, with no
       code (the owner's has no limit), and the plan line says Owner. The sidebar's **Admin**
       button opens the Admin view's Testers panel in the stage, and closes it again.
7. [ ] Invite a tester there (a third address, `you+tester@gmail.com`): the panel shows their
       temporary password once, with **Copy**, and **Done** closes it; nothing is emailed. **End
       access** for it after.

**Gmail codes**

8. [ ] On the **Gmail codes** card, **Set up** opens the guide. Follow it ([gmail-codes.md](gmail-codes.md)):
       each step's button opens the right Google Cloud page in the browser, and the guide's words
       match what Google shows. Save the client's ID and secret, click **Connect**, finish Google's
       sign-in in the browser, and the card shows the connected address.

**A test sign-up**

9. [ ] Add a profile on the profile card (a test person, or yourself).
10. [ ] The site list loads (the environment's signed catalog; it says why if it can't). Close the
        app and start it in test mode from the Start menu's search box or Command Prompt:
        `"%LOCALAPPDATA%\Programs\prequal-checker\OneProfile.exe" --test-mode`. On the
        **Sign-ups** tab, run one site: it fills the form and stops on the create button, making no
        account.

**A Simple sign-ups YOLO**

11. [ ] Still in test mode, open the **Simple sign-ups** tab (the sign-ups that ask for no ID or
        emailed code). Click **YOLO**, set **Sites at once** to 2, and **Start**. The YOLO card
        shows each site as it goes and how each ended; the others run in hidden windows.
12. [ ] **Stop after these sites** ends it once the running ones finish. Put another window over
        the app during the run: it keeps going. When a run waits on you, the taskbar button
        flashes and a notification shows.

**Billing, in test mode**

13. [ ] Sign out: the window shows the sign-in screen alone, with nothing of the profile, the
        sites or Activity. Create the account with the ordinary address (or sign in), which adds
        this computer at once: a new account sees its trial first ("Free trial: 30 of 30 sign-ups
        left", no countdown), and **Start using OneProfile** opens the app, with an empty profile of
        its own (none of the owner's). Its card says the same. Run a prequalification: it is
        refused, saying the trial covers sign-ups and simple sign-ups. Run one sign-up site (the
        create button clicked): the card says 29 of 30; run the same site again: still 29.
14. [ ] **OneProfile Pro · $199/mo · 2 computers · unlimited profiles**: Stripe Checkout opens in the browser,
        saying test mode, with the account's email filled in and $199 a month. Pay with the
        test card `4242 4242 4242 4242`, any future date, any CVC and ZIP. The page you come back
        to says to return to the app; within seconds the card says Pro, renewing in a month.
        **Switch to yearly** then opens Stripe's portal on confirming the move ($699 a year, less
        the unused month); confirmed, the card says "Pro yearly · renews <a year on>", with
        **Switch to monthly** by it.
15. [ ] **Switch to Run** opens Stripe Checkout for OneProfile Run, saving a card (nothing charged
        now, the page says each run is charged $50 per profile as it starts): save the test card,
        and within seconds the card says "Pro plan · Run from <the Pro month's end>", Pro staying
        on until then. **Manage** opens Stripe's portal, where Pro can be renewed instead. (On an
        account with no Pro, the card says "Run plan · $50 a run" at once.) On Run, a YOLO run
        outside test mode is charged $50 before it starts, and the card says "1 run this month ·
        $50 charged" once its first site starts; YOLO in the other sections that day is charged
        nothing. With the declining test card `4000 0000 0000 0002` saved, the run doesn't start
        and the card says "Card declined" with **Update card**.

**Taking the session over from a second computer**

16. [ ] Sign out on the PC and sign in with the owner's account again. On the Mac, open OneProfile
        and sign in with the same account: the Mac is added at once.
17. [ ] The Mac says the account uses OneProfile on one computer at a time and names the PC: click
        **Use it here instead**, and the Mac has the session at once.
18. [ ] Back on the PC, the app says another computer took over your session (and when), and
        nothing runs there; a run that was going stopped after its step. **Use it here instead**
        on the PC takes it back, and the Mac then says the same.

**Moving the profiles over from the Mac**

19. [ ] On the Mac, signed in with the owner's account (**Use it here instead** first, if it says
        the PC has the session), open the profile menu and choose **Export profiles to a
        file…**. A passphrase under 12 characters, or two that don't match, is refused; the hint
        under it says Weak, Fair or Strong as you type. Export a strong one and save the
        `.oneprofile` file, then carry it to the PC (a USB stick, or an email to yourself).
20. [ ] On the PC, signed in with the same account (taking the session back the same way),
        **Import profiles from a file…** and pick it. A wrong passphrase says so and changes
        nothing. The right one lists the Mac's profiles with what each carries, and the plan's
        limit under them; a profile named as one on the PC offers **Keep both** or **Replace**.
        Import: the profiles show at once with their site outcomes, and the Gmail codes card asks
        to connect Gmail again.

**Restart, update and uninstall**

21. [ ] Quit (close the window) and start OneProfile again from the Start menu: still signed in,
        with the profiles, Gmail connection and site outcomes as they were.
22. [ ] If a newer release is published while the app runs, the sidebar's top says it is ready to
        install with **Restart to update** (within 4 hours, or at the next start).
23. [ ] **Settings > Apps > Installed apps**, OneProfile's **...** menu, **Uninstall**: it goes from
        the Start menu and `%LOCALAPPDATA%\Programs\prequal-checker`. Its data stays in
        `%APPDATA%\OneProfile` (profiles, encrypted with this Windows account's key, and the
        sign-in), so a reinstall finds it; delete that folder to remove everything.
24. [ ] Afterwards, from the Mac: remove the PC from the accounts (the Account card's **Manage**
        on the Mac, or `npm run admin -- --env <env> show <email>` to check), and delete the test
        accounts you made for it.
