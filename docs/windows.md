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
      plus-addresses to your inbox). The first is the owner's, unrestricted and never billed, for
      the device and session steps; the second an ordinary one, for the checkout. In dev and staging,
      SES is in its sandbox: each address gets codes only once it is verified there (deployment.md,
      section 10), so verify both, and open the link SES emails to each:

      ```sh
      aws sesv2 create-email-identity --email-identity you+pc1@gmail.com --profile prequal-main --region us-east-1
      ```

- [ ] The Mac has the same release installed (the `.dmg` beside the `.exe`), for the session step.

**Install**

1. [ ] On the PC, open the download link in Edge or Chrome. If the browser says the file "isn't
       commonly downloaded", open the download's **...** menu and choose **Keep** (Edge: **Keep
       anyway** under **Show more**).
2. [ ] Run `OneProfile-latest-win-x64.exe`. Windows shows "Windows protected your PC", as the app
       isn't code-signed (the unknown developer): click **More info**, check the app is
       OneProfile, then **Run anyway**. It installs for your Windows user alone, asking for no
       administrator rights, and opens OneProfile. It is in the Start menu as OneProfile.
3. [ ] The window opens in front, fits the screen, and the sidebar's Account card says to sign in.
       If Windows Firewall asks about OneProfile at any point, **Cancel** is fine.

**Sign in, and add this computer**

4. [ ] **Create account** on the Account card with the owner's address (or **Sign in** if it has
       one: the owner's own account is made with an emailed temporary password, which the first
       sign-in replaces with your own). The emailed code (from `no-reply@verificationemail.com`)
       confirms the address.
5. [ ] Tick the box agreeing to the Terms of Service and Privacy Policy; both links open readable
       pages in the browser.
6. [ ] The card asks to **Add this computer**, and an email with a code comes to the account's
       address (from the environment's sender: "OneProfile (dev)" or "OneProfile (staging)").
       Enter it: the card shows "This computer is on your account" (the owner's has no limit), and
       the plan line says Owner. The sidebar's **Admin** button opens the Admin view's Testers
       panel in the stage, and closes it again.
7. [ ] **Send a new code** within a minute is refused; a wrong code says how many tries are left.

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

13. [ ] Sign out, and sign in (or create the account) with the ordinary address, adding this
        computer with its emailed code. Its card says it is on a trial.
14. [ ] **Get Pro**: Stripe Checkout opens in the browser, saying test mode, with the account's
        email filled in and $59.95 a month. Pay with the test card `4242 4242 4242 4242`, any
        future date, any CVC and ZIP. The page you come back to says to return to the app; within
        seconds the card says Pro, renewing in a month.
15. [ ] **Manage** opens Stripe's portal: change to Starter (it shows $0.00 due, the unused time
        credited), then cancel; back in the app the card says the subscription is cancelled,
        with access until the period's end, and **Resubscribe**.

**Taking the session over from a second computer**

16. [ ] Sign out on the PC and sign in with the owner's account again. On the Mac, open OneProfile
        and sign in with the same account, adding the Mac with its code if it asks.
17. [ ] The Mac says the account uses OneProfile on one computer at a time and names the PC: click
        **Use it here instead**, enter the code emailed to the account, and the Mac has the
        session.
18. [ ] Back on the PC, the app says another computer took over your session (and when), and
        nothing runs there; a run that was going stopped after its step. **Use it here instead**
        on the PC, with its own emailed code, takes it back, and the Mac then says the same.

**Restart, update and uninstall**

19. [ ] Quit (close the window) and start OneProfile again from the Start menu: still signed in,
        with the profiles, Gmail connection and site outcomes as they were.
20. [ ] If a newer release is published while the app runs, the sidebar's top says it is ready to
        install with **Restart to update** (within 4 hours, or at the next start).
21. [ ] **Settings > Apps > Installed apps**, OneProfile's **...** menu, **Uninstall**: it goes from
        the Start menu and `%LOCALAPPDATA%\Programs\prequal-checker`. Its data stays in
        `%APPDATA%\prequal-checker` (profiles, encrypted with this Windows account's key, and the
        sign-in), so a reinstall finds it; delete that folder to remove everything.
22. [ ] Afterwards, from the Mac: remove the PC from the accounts (the Account card's **Manage**
        on the Mac, or `npm run admin -- --env <env> show <email>` to check), delete the test
        accounts you made for it, and the SES identities:
        `aws sesv2 delete-email-identity --email-identity you+pc1@gmail.com --profile prequal-main --region us-east-1`.
