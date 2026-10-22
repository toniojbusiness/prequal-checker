/**
 * What's new in each version, as the app shows it once after updating to it (whatsNew.ts), and
 * again from the sidebar's "What's new". Newest first. Each release adds its version's notes here
 * before it is made (docs/deployment.md, "Publishing a release"): the release script refuses a
 * version without them, and a test that package.json's version has them.
 *
 * Written for customers: a few short, plain lines on what they will notice, in their words.
 * Nothing internal: no backend, workflow, environment or file names, no pull request numbers.
 */

export interface ReleaseNotes {
  /** MAJOR.MINOR.PATCH, as package.json's version. */
  version: string;
  notes: readonly string[];
}

export const RELEASE_NOTES: readonly ReleaseNotes[] = [
  {
    version: "1.3.5",
    notes: [
      "Reinstalling OneProfile on the same computer no longer counts as a second computer.",
    ],
  },
  {
    version: "1.3.4",
    notes: [
      "Run several profiles at once: a YOLO run, a scheduled run or your phone can take more than one profile, each with its share of Sites at once.",
      "A site that already has your account now shows Account exists, counted with your accounts instead of under Needs you.",
      "Mark all done: clear Needs you in one go, with Undo, or take a site back later from Marked done by you.",
      "Your account card now shows free months and discounts clearly.",
    ],
  },
  {
    version: "1.3.3",
    notes: [
      "See how many profiles your access covers, right on the profile card.",
    ],
  },
  {
    version: "1.3.2",
    notes: [
      "Control OneProfile from your phone: pair with a QR code, start and stop runs, answer codes, and get notified when a YOLO run finishes.",
    ],
  },
  {
    version: "1.3.1",
    notes: [
      "Switch to yearly and pay only the difference: moving OneProfile Pro from monthly to yearly charges the year less the unused part of your month, and shows you the amount before you confirm.",
      "YOLO Everything: run every section in one go.",
      "Sites at once now matches what your computer can handle.",
      "Runs move on faster when a site's email code doesn't arrive.",
      "More sign-ups succeed: smarter retries, late emails caught, fewer blocked clicks.",
    ],
  },
  {
    // The first version that shows its notes: it tells of what came since the last version
    // customers were told about, 1.2.9's included, as no app showed 1.2.9's.
    version: "1.3.0",
    notes: [
      "Backup: keep your profiles backed up and in sync on your computers, encrypted with a passphrase only you know. Turn it on from the profile card, and restore them on a new computer with the same passphrase.",
      "OneProfile Pro yearly: $699 a year, beside monthly. Switch between the two from your account.",
      "Your data: download everything OneProfile keeps about your account, or delete your account, from the Account card.",
      "Report a problem: from any screen, send us a note with the app's logs, your profile details taken out. You see exactly what is sent first.",
      "Inbox cleanup: with Gmail connected, unsubscribe from the marketing emails your sign-ups send, whenever you like or after each scheduled run.",
      "What's new: after each update, a short list like this one shows what changed. Find it again any time under What's new, at the bottom of the sidebar or in the Help menu.",
      "Macs download and install OneProfile's updates themselves. macOS asks one last time whether OneProfile Keychain may use the key to your saved profiles: choose Always Allow, and no later update asks again.",
      "Windows updates install smoothly: no more \"cannot be closed\" or \"Failed to uninstall old application files\" errors, and if another program holds up the installer, it says which one.",
    ],
  },
  {
    version: "1.2.9",
    notes: [
      "Macs now download and install OneProfile's updates themselves.",
      "If another program holds up the Windows installer, it says which one.",
    ],
  },
];
