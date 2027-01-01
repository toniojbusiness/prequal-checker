/**
 * What's new in each version, as the app shows it once after updating to it (whatsNew.ts), and
 * again from the sidebar's "What's new", and every version's in Version history. Newest first,
 * from 1.2.4, the first version released to customers. Each release adds its version's notes here
 * before it is made (docs/deployment.md, "Publishing a release"): the release script refuses a
 * version without them, and a test that package.json's version has them, and every version before.
 *
 * Written for customers: a few short, plain lines on what they will notice, in their words.
 * Nothing internal: no backend, workflow, environment or file names, no pull request numbers.
 * Each note is translated into every language the app has (src/shared/locales/releaseNotes.ts), as
 * the translation test asks.
 */

import { mark } from "../shared/i18n";

export interface ReleaseNotes {
  /** MAJOR.MINOR.PATCH, as package.json's version. */
  version: string;
  /** YYYY-MM-DD, the day it was released to customers (Pacific time): for a new version, the day it is made. */
  date: string;
  notes: readonly string[];
}

export const RELEASE_NOTES: readonly ReleaseNotes[] = [
  {
    version: "1.6.0",
    date: "2026-12-31",
    notes: [
      mark("New: Welcome offers, under Sign-ups. Turn it on, and the app lists the discounts and codes stores emailed you after its sign-ups. It reads those emails only on this computer."),
    ],
  },
  {
    version: "1.5.0",
    date: "2026-12-18",
    notes: [
      mark("New Offers board, under Prequalification: each prequalification's last result for your profile in one place, offers first, with their terms and what changed since the check before."),
      mark("Profile check before a run: the app tells you which details are missing or that sites won't take, and how many sites would stop for them. Fix opens each one in the profile editor."),
      mark("A run no longer waits for a platform's sign-up limit. It finishes, and leaves those sites for the next run."),
      mark("More prequalifications, including loan rate checks the app fills and you submit yourself."),
      mark("30 more store card applications in Hard pull."),
      mark("Many sites you reported were fixed or removed."),
      mark("Support on Telegram is now @keionlv."),
    ],
  },
  {
    version: "1.4.0",
    date: "2026-12-01",
    notes: [
      mark("New Hard pull section: banks' and stores' own credit applications. The app fills each one, and you submit it yourself. Each one you submit is a hard credit check."),
      mark("With many profiles, the YOLO confirmation now fits the window and scrolls, so you can always reach Sites at once and start the run."),
      mark("Clearer, more direct wording across the app."),
      mark("Prequalification fixes: Barclays and Breeze fill again. Three that may be hard credit checks were removed."),
      mark("We updated the Terms of Service and Privacy Policy to say what the Hard pull section does. You agree to them once, the next time you open OneProfile."),
    ],
  },
  {
    version: "1.3.9",
    date: "2026-10-29",
    notes: [
      mark("Choose your language: English, Spanish, Simplified Chinese, Vietnamese, Tagalog, Korean, French, Portuguese (Brazil) or Russian, from Language beside Theme in the sidebar, or on the sign-in screen."),
      mark("We updated the Privacy Policy to say how the app tells OneProfile how each site's run ended. You agree to it once, the next time you open OneProfile."),
      mark("Help improve sites, on the Account card: the app tells OneProfile how each site's run ended, with your details taken out, so broken sites get fixed. Never your profiles, emails or codes. Turn it off there anytime."),
    ],
  },
  {
    version: "1.3.8",
    date: "2026-10-29",
    notes: [
      mark("Change your account's email from the Account card: we send a code to the new address, and your billing email follows."),
      mark("Clearer, safer quotes: a test run now stops before any credit check, consumer report or insurance score notice or consent, wherever it sits on the page, and before the button that shows your quote."),
      mark("Deleting your account no longer mentions profiles when it had none on this computer."),
    ],
  },
  {
    version: "1.3.7",
    date: "2026-10-22",
    notes: [
      mark("Each profile connects the Gmail you choose: Google asks which account, and each profile shows which Gmail it reads, with a warning if it isn't the email the profile signs up with."),
      mark("Clearer Gmail setup, one step at a time, with links straight to each page you need."),
      mark("When Google ends a Gmail connection, click Reconnect Gmail and choose the same Gmail to bring it back."),
      mark("Version history: see what came in every version, from What's new, the sidebar or the Help menu."),
    ],
  },
  {
    version: "1.3.5",
    date: "2026-10-21",
    notes: [
      mark("Reinstalling OneProfile on the same computer no longer counts as a second computer."),
    ],
  },
  {
    version: "1.3.4",
    date: "2026-10-21",
    notes: [
      mark("Run several profiles at once: a YOLO run, a scheduled run or your phone can take more than one profile, each with its share of Sites at once."),
      mark("A site that already has your account now shows Account exists, counted with your accounts instead of under Needs you."),
      mark("Mark all done: clear Needs you in one go, with Undo, or take a site back later from Marked done by you."),
      mark("Your account card now shows free months and discounts clearly."),
    ],
  },
  {
    version: "1.3.3",
    date: "2026-10-19",
    notes: [
      mark("See how many profiles your access covers, right on the profile card."),
    ],
  },
  {
    version: "1.3.2",
    date: "2026-10-18",
    notes: [
      mark("Control OneProfile from your phone: pair with a QR code, start and stop runs, answer codes, and get notified when a YOLO run finishes."),
    ],
  },
  {
    version: "1.3.1",
    date: "2026-10-18",
    notes: [
      mark("Switch to yearly and pay only the difference: moving OneProfile Pro from monthly to yearly charges the year less the unused part of your month, and shows you the amount before you confirm."),
      mark("YOLO Everything: run every section in one go."),
      mark("Sites at once now matches what your computer can handle."),
      mark("Runs move on faster when a site's email code doesn't arrive."),
      mark("More sign-ups succeed: smarter retries, late emails caught, fewer blocked clicks."),
    ],
  },
  {
    // The first version that shows its notes: it tells of what came since the last version
    // customers were told about, 1.2.9's included, as no app showed 1.2.9's. Those before it were
    // written later, for Version history.
    version: "1.3.0",
    date: "2026-10-17",
    notes: [
      mark("Backup: keep your profiles backed up and in sync on your computers, encrypted with a passphrase only you know. Turn it on from the profile card, and restore them on a new computer with the same passphrase."),
      mark("OneProfile Pro yearly: $699 a year, beside monthly. Switch between the two from your account."),
      mark("Your data: download everything OneProfile keeps about your account, or delete your account, from the Account card."),
      mark("Report a problem: from any screen, send us a note with the app's logs, your profile details taken out. You see exactly what is sent first."),
      mark("Inbox cleanup: with Gmail connected, unsubscribe from the marketing emails your sign-ups send, whenever you like or after each scheduled run."),
      mark("What's new: after each update, a short list like this one shows what changed. Find it again any time under What's new, at the bottom of the sidebar or in the Help menu."),
      mark("Macs download and install OneProfile's updates themselves. macOS asks one last time whether OneProfile Keychain may use the key to your saved profiles: choose Always Allow, and no later update asks again."),
      mark("Windows updates install smoothly: no more \"cannot be closed\" or \"Failed to uninstall old application files\" errors, and if another program holds up the installer, it says which one."),
    ],
  },
  {
    version: "1.2.9",
    date: "2026-10-17",
    notes: [
      mark("Macs now download and install OneProfile's updates themselves."),
      mark("If another program holds up the Windows installer, it says which one."),
    ],
  },
  {
    version: "1.2.8",
    date: "2026-10-17",
    notes: [
      mark("Important news from us now shows in a slim line across the top of the app. Click it to read more, or dismiss it."),
    ],
  },
  {
    version: "1.2.7",
    date: "2026-10-16",
    notes: [
      mark("Windows updates no longer stop on \"cannot be closed\" or \"Failed to uninstall old application files\"."),
      mark("Opening OneProfile again while it is already open brings up the open window instead of a second copy."),
    ],
  },
  {
    version: "1.2.6",
    date: "2026-10-16",
    notes: [
      mark("Fixed OneProfile closing in the middle of a YOLO run on some sites."),
    ],
  },
  {
    version: "1.2.5",
    date: "2026-10-15",
    notes: [
      mark("Get started: a short guide on the overview walks you through adding a profile, connecting Gmail and a free test run."),
      mark("A YOLO run shows its progress as it goes: sites done, time left, and what needs you."),
      mark("Quick filters for the site list, and a New badge on sites added since your last visit."),
      mark("Schedule a YOLO run for a time of day, once or every day. Sites that fail get one more try later in the run."),
      mark("Promo codes at checkout, and a referral link on the Account card: a $50 credit for each friend who joins with it and pays."),
      mark("Suggest a site you'd like OneProfile to sign up for, right from the app."),
      mark("Fixed the app sometimes waiting on \"Checking your account\" with nothing happening."),
    ],
  },
  {
    version: "1.2.4",
    date: "2026-10-15",
    notes: [
      mark("The first release of OneProfile: fill in your details once, and it signs you up on site after site for you."),
    ],
  },
];
