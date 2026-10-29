import type { HeldItem, ReportWhole } from "./accountData.ts";
import type { BackupVersion } from "./backups.ts";
import { timestamp } from "./http.ts";
import type { UserDevice, UserProfile } from "./users.ts";

/**
 * What GET /account/data answers (docs/api-contract.md): everything OneProfile's servers hold about
 * the account, in a file its owner can read: the sign-in the user pool keeps (its email, when it
 * was made, its two-step sign-in, the sign-in devices it remembers), then each kind of item the
 * table holds about it under a name that says what it is, each item's attributes as they are kept
 * (but the table's keys, and its time to live as a date), newest kinds of item included as
 * "other" with their key, so nothing held is left out. And what isn't in it, and where that is.
 */

/** The sections of the file, by the kind of item: its partition's prefix, then its sort key's. */
const SECTIONS: ReadonlyArray<{ pk: string; sk?: string; name: string; id?: string }> = [
  { pk: "USER#", sk: "ACCOUNT", name: "account" },
  { pk: "USER#", sk: "TERMS#", name: "termsAccepted", id: "version" },
  { pk: "USER#", sk: "TRIAL", name: "trial" },
  { pk: "USER#", sk: "SUBSCRIPTION", name: "subscription" },
  { pk: "USER#", sk: "ENTITLEMENTS", name: "limitsChangedForYourAccount" },
  { pk: "USER#", sk: "TESTER", name: "testerAccess" },
  { pk: "USER#", sk: "BUSINESS", name: "businessInvitation" },
  { pk: "USER#", sk: "DEVICE#", name: "computers", id: "installationId" },
  { pk: "USER#", sk: "LEASE", name: "session" },
  { pk: "USER#", sk: "PROFILE#", name: "profileFingerprints", id: "fingerprint" },
  { pk: "USER#", sk: "SIGNAL#", name: "securitySignals", id: "at" },
  { pk: "USER#", sk: "USAGE", name: "runsThisMonth" },
  { pk: "USER#", sk: "REFERRED", name: "referralCodeYouEntered" },
  { pk: "USER#", sk: "CREDITS", name: "referralCredits" },
  { pk: "USER#", sk: "PROMOTION#", name: "promoCodesRedeemed", id: "promotionCodeId" },
  { pk: "USER#", sk: "VERIFY#", name: "emailedCodes", id: "code" },
  { pk: "USER#", sk: "TAKEOVER#", name: "emailedCodes", id: "code" },
  { pk: "RUNS#", sk: "TRIALSIGNUP#", name: "trialSignups", id: "signup" },
  { pk: "RUNS#", sk: "RUN#", name: "runs", id: "runId" },
  { pk: "RUNS#", sk: "COVER#", name: "runCovers", id: "cover" },
  { pk: "RUNS#", sk: "CREDITUSE#", name: "creditsOnInvoices", id: "invoiceId" },
  { pk: "PHONE#", sk: "PAIRING", name: "phonePairing" },
  { pk: "PHONE#", sk: "PAIR#", name: "pairedPhones", id: "pairId" },
  { pk: "PHONE#", sk: "CONN#", name: "phoneConnections", id: "connectionId" },
  { pk: "PHONEUSE#", sk: "LIMIT#", name: "phoneRequestsCounted", id: "window" },
  // A ticket to the relay given, by its hash, and the ticket's own item while it lasts (a minute).
  { pk: "PHONEUSE#", sk: "TICKET#", name: "relayTicketsGiven", id: "ticket" },
  { pk: "TICKET#", name: "relayTickets", id: "ticket" },
  // Each connection's second item, which the relay finds its account by.
  { pk: "RELAYCONN#", name: "phoneConnectionLookups", id: "connectionId" },
  { pk: "SITEREQUESTS", name: "siteRequests" },
  { pk: "OWEDREFERRALS", name: "referralCreditOwed" },
  { pk: "OPENRUNS", name: "runsBeingSettled" },
  { pk: "AUDIT", name: "changesToYourAccess" },
  { pk: "REPORTS", name: "problemsReported" },
  { pk: "REPORTLIMIT#", sk: "DAY#", name: "problemsReportedToday", id: "day" },
  // How many sites' outcomes its apps sent that day: the outcomes themselves name no account.
  { pk: "SITEOUTCOMELIMIT#", sk: "DAY#", name: "siteOutcomesSentToday", id: "day" },
  { pk: "REFERRALCODE#", name: "yourReferralCode", id: "code" },
  { pk: "TRIALCOMPUTER#", name: "trialComputers", id: "computer" },
];

/** What the file says first, and what it doesn't hold. */
export const ABOUT =
  "Everything OneProfile's servers hold about your OneProfile account, as of exportedAt. Times are UTC. Codes such as a computer's, a profile's or a site's are scrambled on your computer or our servers, so they can't be turned back into what they were made from.";
export const NOT_HERE = {
  profiles: "Your profiles (each person's details), the passwords saved for sites, your Gmail connection and your results never reach our servers in a form we can read: they are on your computer, encrypted. If you turned on backup, your profiles and their results are also in your backup (its versions are listed under backup), encrypted on your computer with your backup passphrase, which we never have: Restore in the app brings them back.",
  payments: "Stripe keeps your card, invoices and payments: see them with Manage billing in the app, or ask Stripe. The ids above are Stripe's for your customer record, subscription and payments.",
  requestLogs: "Each request the app makes is logged (its time, what was asked, the result, your IP address, the app's user agent and your account id) for about 90 days, to run and secure the service. Ask us for them if you want them.",
};

/** What the file says of the backup's versions. */
export const BACKUP_ABOUT = "Your backup of your profiles, encrypted on your computer with your backup passphrase before it was sent: we keep only these encrypted copies, and can't open them. The newest is your backup now; each earlier one is kept 30 days after a newer one replaced it. Delete backup in the app deletes them all.";

/** A value as the file says it: a set as a list, a number set as one; anything else as it is. */
function plain(value: unknown): unknown {
  if (value instanceof Set) return [...value].sort();
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  return value;
}

/** An item's attributes as the file says them: the table's keys out, its time to live a date, its own key's part named `id` where the kind has one. */
function entry(item: HeldItem, section: (typeof SECTIONS)[number] | undefined): Record<string, unknown> {
  const { PK, SK, GSI1PK: _gsiPk, GSI1SK: _gsiSk, expiresAt, ...rest } = item;
  const own = section?.id ? (section.sk ? SK.slice(section.sk.length) : PK.slice(section.pk.length)) : null;
  return {
    ...(section ? {} : { key: `${PK} ${SK}` }),
    ...(section?.id && own && !(section.id in rest) ? { [section.id]: own } : {}),
    ...(plain(rest) as Record<string, unknown>),
    ...(typeof expiresAt === "number" ? { deletedAfter: timestamp(new Date(expiresAt * 1000)) } : {}),
  };
}

/**
 * The file of everything held about the account at `at`: the user pool's sign-in (`user`,
 * `devices`), the table's `items`, the problems it reported, whole (`reports`), and the versions of
 * its backup kept (`backup`: each one's size and time, as what it holds is sealed with a key only the
 * user's passphrase makes).
 */
export function dataExport(at: Date, userId: string, user: UserProfile | null, devices: readonly UserDevice[], items: readonly HeldItem[], reports: readonly ReportWhole[] = [], backup: readonly BackupVersion[] = []): Record<string, unknown> {
  const sections: Record<string, Array<Record<string, unknown>>> = {};
  for (const item of items) {
    const section = SECTIONS.find((s) => item.PK.startsWith(s.pk) && (!s.sk || item.SK.startsWith(s.sk)));
    (sections[section?.name ?? "other"] ??= []).push(entry(item, section));
  }
  // One of a kind (the account, its trial): the item, not a list of one.
  const single = new Set(SECTIONS.filter((s) => s.sk && !s.id).map((s) => s.name));
  const held = Object.fromEntries(Object.entries(sections).map(([name, list]) => [name, single.has(name) && list.length === 1 ? list[0] : list]));
  return {
    about: ABOUT,
    exportedAt: timestamp(at),
    userId,
    signIn: user ? { ...user, rememberedDevices: devices } : null,
    ...held,
    ...(reports.length ? { problemsReportedInFull: reports } : {}),
    ...(backup.length ? { backup: { about: BACKUP_ABOUT, versions: backup.map(({ size, updatedAt, latest }) => ({ bytes: size, uploadedAt: updatedAt.replace(/\.\d{3}Z$/, "Z"), latest })) } } : {}),
    notIncluded: NOT_HERE,
  };
}
