import type { Category } from "./categories";
import type { GmailGuideLink } from "./gmailClient";
import { type AppLanguage, mark } from "./i18n";
import type { OfferCheck, OfferTerms } from "./offers";
import type { ProfileCheck, ProfileCheckAsk } from "./profileCheck";
import type { WelcomeMark, WelcomeOffer } from "./welcomeOffers";

export const SIDEBAR_WIDTH = 360;

export type HousingStatus = "rent" | "own" | "other";
export type EmploymentStatus = "employed" | "self-employed" | "unemployed" | "retired" | "student" | "other";
export type BankAccounts = "checking-and-savings" | "checking" | "savings" | "none";
export type YesNo = "yes" | "no";
export type Language = "english" | "spanish";
/** Empty means "not set": the question is left for the user. */
export type PhoneType = "" | "mobile" | "home" | "work";
/** Time with the current employer. Empty means "not set": the question is left for the user. */
export type EmploymentLength = "" | "under-1" | "1-2" | "2-5" | "5-plus";
/** Empty means "prefer not to say": the question is skipped. */
export type Education = "" | "less-than-high-school" | "high-school" | "some-college" | "bachelors" | "graduate";

export type CardPreference = "" | "cash-back" | "travel" | "airline" | "cruise" | "low-interest" | "student" | "building-credit" | "no-preference";
export type LoanPurpose =
  | "" | "debt-consolidation" | "credit-card-refinancing" | "home-improvement" | "major-purchase" | "car" | "medical"
  | "business" | "moving" | "vacation" | "wedding" | "other";
/** Insurance quotes' answers (Profile's Driver, Vehicle, Pets, Home and Health fields). */
export type MaritalStatus = "" | "single" | "married" | "divorced" | "widowed" | "domestic-partner";
export type VehicleUse = "" | "commute" | "pleasure" | "business";
export type PetSpecies = "" | "dog" | "cat";
export type PetSex = "" | "male" | "female";
export type PetSize = "" | "small" | "medium" | "large";
export type HomeType = "" | "house" | "townhouse" | "condo" | "apartment" | "mobile";
/** Whether the user has a vehicle, and how it's paid for (OneMain secures loans with one). */
export type Vehicle = "" | "paid-off" | "loan" | "leasing" | "none";
export type Gender = "" | "female" | "male" | "non-binary" | "prefer-not";
/** A name's title; "none" picks a site's "No title" option. */
export type NamePrefix = "" | "mr" | "ms" | "mrs" | "miss" | "mx" | "dr" | "none";
/** A name's suffix; empty means none, and a site's suffix box is left empty. */
export type NameSuffix = "" | "jr" | "sr" | "ii" | "iii" | "iv" | "v";
/** The period an income is shown and entered in, in the profile editor. It is always stored yearly. */
export type IncomePeriod = "annual" | "monthly";

/** Job categories as sites list them (U.S. Bank's list); matched to a site's own wording. */
export const JOB_CATEGORIES = [
  mark("Accountant"), mark("Actor/Artist/Dancer"), mark("Administrative/Clerical/Human Resources"), mark("Architect"), mark("Attorney/Judge/Legal"),
  mark("Banking/Investments"), mark("Cashier/Clerk"), mark("Casino/Gaming"), mark("CEO/Executive"), mark("Construction/Electrician/Plumbing"),
  mark("Conv. Store Mgr/Owner"), mark("Counselor/Psychologist"), mark("Doctor/Dentist"), mark("EMT/Fire/Police"), mark("Engineer"), mark("Farming/Agriculture"),
  mark("Fitness/Health/Professional Sports"), mark("Food Services/Server/Cook/Bartender"), mark("Government Official/Politician"),
  mark("Hair Stylist/Salon/Spa"), mark("Homemaker"), mark("Hospitality/Travel"), mark("Information Technology/Software Development"), mark("Insurance"),
  mark("Jeweler"), mark("Journalist"), mark("Landscaping"), mark("Manufacturing"), mark("Marketing"), mark("Mechanic/Automotive"), mark("Military"), mark("Musician"),
  mark("Nurse/Medical Technician/Healthcare"), mark("Pharmacist/Scientist"), mark("Pilot/Flight Attendant"), mark("Project Management"),
  mark("Real Estate/Property Mgmt"), mark("Religious Professionals"), mark("Restaurant Owner"), mark("Retail Store Owner"), mark("Sales/Retail"),
  mark("School/College Administration"), mark("Student"), mark("Social Worker"), mark("Teacher/Professor"), mark("Transportation"), mark("Unemployed"), mark("Other"),
] as const;

/** An answer the user gave on a site to a multiple-choice question the profile had no field for. */
export interface SavedAnswer {
  /** The question as the site words it, normalised by answerKey(). */
  question: string;
  /** The option's text, as the site showed it. */
  answer: string;
}

/**
 * A site question: one a site asked that the profile has no field for (Six Flags' "Select Home
 * Park"), kept with the profile so the user answers it once, under Profile > Site questions, and
 * later runs on that site fill it. It holds the site's wording and options, never a profile value.
 */
export interface SiteQuestionEntry {
  /** The site's id. */
  site: string;
  /** Its name, as the site list shows it. */
  siteName: string;
  /** The question as the site words it: a radio group's question, another control's label. */
  question: string;
  /** Text: a box to type in. Choice: a dropdown or radio buttons, picked by option text. */
  control: "text" | "choice";
  /** A choice's options as the site showed them; empty where it hasn't been seen open yet. */
  options: string[];
  /** The user's answer, an option's text for a choice; empty while unanswered. */
  answer: string;
  /** What the site said when it turned the saved answer down, which made it unanswered again. */
  rejected?: string;
  /** When the site last asked it, ISO; absent for a question listed from site reports. */
  at?: string;
  /** For a question listed ahead of time: when a run asks it. */
  note?: string;
}

/**
 * Another profile's answer to one of this profile's unanswered site questions, which the editor
 * offers ("Use the answer from <from>"): never copied unless the user takes it, and never for a
 * question asking for personal data (src/main/sharedAnswers.ts).
 */
export interface OfferedAnswer {
  site: string;
  question: string;
  answer: string;
  /** The other profile's name. */
  from: string;
}

/** An answer to a site question from the profile editor, or its removal. */
export interface SiteAnswerInput {
  site: string;
  question: string;
  answer: string;
  remove?: boolean;
}

/** A site question's identity: its site and wording, normalised. */
export function siteQuestionKey(q: Pick<SiteQuestionEntry, "site" | "question">): string {
  return `${q.site}\n${answerKey(q.question)}`;
}

export interface Profile {
  firstName: string;
  /** Optional; empty means "no middle name". */
  middleName: string;
  lastName: string;
  /** Jr., Sr., II and so on, for a site's suffix question; never part of the first or last name. */
  nameSuffix: NameSuffix;
  /** YYYY-MM-DD. Optional; empty means none saved: a site that asks for it stops, saying so. */
  dateOfBirth: string;
  /** 9 digits, no dashes. Optional, as the date of birth is. */
  ssn: string;
  email: string;
  /**
   * For sign-ups that ask you to choose a username. Optional; empty means none: those boxes go to
   * the user, as does one the site refuses (taken, or not its length or characters).
   */
  username: string;
  /** 10 digits, no formatting */
  phone: string;
  phoneType: PhoneType;
  addressLine1: string;
  addressLine2: string;
  city: string;
  /** 2-letter USPS code */
  state: string;
  /** 5 digits */
  zip: string;
  /** Before-tax yearly income. */
  annualIncome: number;
  /** After-tax yearly income; null means "not set". */
  netAnnualIncome: number | null;
  /** The periods the editor shows the two incomes in, as last chosen. */
  incomePeriod: IncomePeriod;
  netIncomePeriod: IncomePeriod;
  /** "Does your income come from disability, retirement or Social Security?" Empty means not set. */
  benefitIncome: "" | YesNo;
  monthlyHousingPayment: number;
  housingStatus: HousingStatus;
  employmentStatus: EmploymentStatus;
  occupation: string;
  employmentLength: EmploymentLength;
  education: Education;
  bankAccounts: BankAccounts;
  /** "If approved, do you intend to use your card for cash advances?" */
  cashAdvance: YesNo;
  usCitizen: YesNo;
  /** "Do you have citizenship in another country?" */
  otherCitizenship: YesNo;
  preferredLanguage: Language;
  /**
   * Password for an account a site requires partway through its prequalification (Carvana).
   * Empty means none: those steps are handed to the user. Never shown in the sidebar.
   */
  accountPassword: string;
  /**
   * Other passwords for sites that turn the main one down (PasswordVariant): one of letters and
   * digits only, one of 16 or more characters, and one of 15 or more characters with at least one
   * of !@#$%^&*. Empty means none. Never shown in the sidebar.
   */
  accountPasswordNoSpecial: string;
  accountPasswordLong: string;
  accountPasswordLongSpecial: string;
  /**
   * Account passwords saved for one site each, by site id: a site that takes none of the four
   * above (Unity by Hard Rock's rule fits none of one profile's) gets its own, tried before them
   * there and nowhere else. Never shown in the sidebar; a profile saved before this has none.
   */
  sitePasswords: Record<string, string>;

  // More answers some sites ask for. Empty (or null) means "not set": the question goes to the user.
  namePrefix: NamePrefix;
  /** For sign-ups that require one; "prefer-not" picks a site's "Prefer not to say". */
  gender: Gender;
  /** Monthly expenses besides housing (bills, loan payments), in dollars. */
  monthlyExpenses: number | null;
  /** One of JOB_CATEGORIES, for sites that list categories rather than take a job title. */
  jobCategory: string;
  employerName: string;
  /** 10 digits, no formatting. */
  employerPhone: string;
  student: "" | YesNo;
  /** "Have you used credit repair services before?" */
  creditRepair: "" | YesNo;
  /** The kind of card wanted, for sites that ask (Bank of America). */
  cardPreference: CardPreference;
  /** "Would you like to transfer a balance?" */
  balanceTransfer: "" | YesNo;
  /** The loan amount to ask for on loan sites, in dollars. */
  loanAmount: number | null;
  loanPurpose: LoanPurpose;
  vehicle: Vehicle;
  /** "Are you a current or former senior foreign political official, or related to one?" */
  politicallyExposed: "" | YesNo;
  /** A few words naming the account security question to pick, e.g. "first pet". */
  securityQuestion: string;
  /** Its answer. Like the password, never shown in the sidebar. */
  securityAnswer: string;
  /** Tick required terms and soft-pull credit check authorization boxes for the user. */
  agreeToTerms: "" | YesNo;
  /** Agree to be contacted by phone and text where a form asks. */
  contactConsent: "" | YesNo;

  // For insurance quotes, grouped in the editor as Driver, Vehicle, Pets, Home and Health. Empty
  // (or null) means "not set": a quote site that asks hands the question to the user.
  /** The driver's license number. Like the SSN, never shown in the sidebar. */
  driversLicenseNumber: string;
  /** The state that issued it, a 2-letter USPS code. */
  driversLicenseState: string;
  /** YYYY-MM-DD */
  driversLicenseIssued: string;
  /** YYYY-MM-DD */
  driversLicenseExpires: string;
  maritalStatus: MaritalStatus;
  /** "Do you currently have auto insurance?" */
  currentlyInsured: "" | YesNo;
  vehicleYear: number | null;
  vehicleMake: string;
  vehicleModel: string;
  /** 17 characters. */
  vehicleVin: string;
  vehicleAnnualMiles: number | null;
  vehicleUse: VehicleUse;
  petName: string;
  petSpecies: PetSpecies;
  petBreed: string;
  /** In whole years. */
  petAge: number | null;
  petSex: PetSex;
  /** Spayed or neutered. */
  petNeutered: "" | YesNo;
  petSize: PetSize;
  /** "Any pre-existing conditions?" for the pet. */
  petConditions: "" | YesNo;
  homeType: HomeType;
  homeYearBuilt: number | null;
  homeSquareFeet: number | null;
  heightFeet: number | null;
  heightInches: number | null;
  weightPounds: number | null;
  tobaccoUse: "" | YesNo;
  /** "Any medical conditions?" on life and health quotes. */
  healthConditions: "" | YesNo;
  /** Answers given on sites to questions with no field above, reused on later runs. */
  savedAnswers: SavedAnswer[];
  /** Questions sites asked that nothing above answers, with the user's answers (SiteQuestionEntry). */
  siteQuestions: SiteQuestionEntry[];
  /** The version of the questions listed ahead of time (SITE_QUESTIONS_LISTED) already added. */
  siteQuestionsListed: number;
}

/** What the sidebar is allowed to see: the SSN never leaves the main process. */
export type ProfileView = Omit<Profile, "ssn" | "accountPassword" | "accountPasswordNoSpecial" | "accountPasswordLong" | "accountPasswordLongSpecial" | "sitePasswords" | "securityAnswer" | "driversLicenseNumber" | "siteQuestionsListed"> & {
  ssnLast4: string | null;
  hasAccountPassword: boolean;
  hasAccountPasswordNoSpecial: boolean;
  hasAccountPasswordLong: boolean;
  hasAccountPasswordLongSpecial: boolean;
  hasSecurityAnswer: boolean;
  hasDriversLicenseNumber: boolean;
};

/**
 * Which saved account password: the main one (Profile.accountPassword), the one without special
 * characters, the long one, or the long one with a special character. A sign-up types the first that fits the site's rule, in this order.
 */
export type PasswordVariant = "main" | "no-special" | "long" | "long-special" | "site";

/** The four passwords every site may take, in the order a sign-up tries them (not "site", the one saved for a single site). */
export const PASSWORD_VARIANTS: readonly Exclude<PasswordVariant, "site">[] = ["main", "no-special", "long", "long-special"];

/** Each variant's profile field. */
export const PASSWORD_FIELDS = {
  main: "accountPassword",
  "no-special": "accountPasswordNoSpecial",
  long: "accountPasswordLong",
  "long-special": "accountPasswordLongSpecial",
} as const satisfies Record<Exclude<PasswordVariant, "site">, keyof Profile>;

/** The saved values the profile editor can show on request: the SSN and the four passwords. */
export const REVEALABLE = ["ssn", "accountPassword", "accountPasswordNoSpecial", "accountPasswordLong", "accountPasswordLongSpecial"] as const;
export type Revealable = (typeof REVEALABLE)[number];

/** Each variant as the sidebar and the run's log name it: never its value. */
export const PASSWORD_NAMES: Record<PasswordVariant, string> = {
  main: mark("your main password"),
  "no-special": mark("your password without special characters"),
  long: mark("your long password"),
  "long-special": mark("your long password with a special character"),
  site: mark("the password saved for this site"),
};

/**
 * An empty `ssn`, `securityAnswer` or password (`accountPassword` and the other three) keeps the
 * stored one. Site questions are kept as stored, as runs add them while the editor is open: `siteAnswers` answers or removes them.
 * Site passwords (`sitePasswords`) aren't edited there and are kept as stored.
 */
export type ProfileInput = Omit<Profile, "ssn" | "siteQuestions" | "siteQuestionsListed" | "sitePasswords"> & { ssn: string; siteAnswers: SiteAnswerInput[] };

export interface SiteInfo {
  id: string;
  name: string;
  /**
   * A soft-pull prequalification, a hard-pull credit application (filled for the user to submit
   * themselves, never submitted by the app), a site account sign-up, or an insurance or plan quote.
   */
  kind: "prequal" | "hardpull" | "signup" | "quote";
  /** Its start page's domain, "capitalone.com". */
  domain: string;
  /** What kind of business it is: its file's own, or derived (src/main/siteCategories.ts). */
  category: Category;
  /**
   * A simple sign-up (src/main/simpleSignups.ts): it asks for no SSN or other government ID, and
   * needs no code or link from the user's email to finish the account. Never a prequalification or quote.
   */
  simple: boolean;
  /** A prequalification or hard-pull application: its credit check runs on the SSN, so it can't go far without one (main.ts needsSsn). */
  ssn: boolean;
}

/**
 * A section of the site list, its tab, its Overview card and what a YOLO run takes: every site of
 * a kind, or the simple sign-ups, which are under Sign-ups too.
 */
export type SiteSection = SiteInfo["kind"] | "simple";

/** In the sidebar's order: Hard pull beside Prequalification, the other credit checks. */
export const SITE_SECTIONS: readonly SiteSection[] = ["prequal", "hardpull", "signup", "simple", "quote"];

/** Whether a site is in a section's list. */
export function inSection(site: Pick<SiteInfo, "kind" | "simple">, section: SiteSection): boolean {
  return section === "simple" ? site.simple : site.kind === section;
}

/** The kind of the sites a section lists: the simple sign-ups are sign-ups. */
export function sectionKind(section: SiteSection): SiteInfo["kind"] {
  return section === "simple" ? "signup" : section;
}

/** A YOLO run of every section's sites at once, each site once (src/main/yoloStart.ts): its YoloScope. */
export const EVERYTHING = "everything";

/** What a YOLO run takes: one section's sites, or every section's (EVERYTHING). */
export type YoloScope = SiteSection | typeof EVERYTHING;

/** A YOLO run to start, as the sidebar, a scheduled run and the phone's relay ask for one (src/main/yoloStart.ts checkYoloStart). */
export interface YoloStart {
  scope: YoloScope;
  /** How many sites its confirmation said it runs: the start is refused where the list has changed since. */
  count: number;
  /** With the sites done or with an account, too. */
  includeDone: boolean;
  /** How many sites at once, 1 to MAX_PARALLEL (src/main/yoloQueue.ts). */
  parallel: number;
  /**
   * An Everything run that takes the Hard pull applications too, last (src/main/yoloStart.ts
   * EVERYTHING_ORDER): it leaves them out unless its confirmation picks them. Nothing else counts it.
   */
  hardPull?: boolean;
  /**
   * A run of several profiles at once (docs/multi-profile-runs.md): each one's part, in place of
   * `count` and `parallel`, which are then the profile in use's alone. Their Sites at once add up
   * to no more than the computer's.
   */
  profiles?: YoloShare[];
}

/** One profile's part of a YOLO run of several profiles at once: its sites, as its confirmation counted them, and how many of them at once. */
export interface YoloShare {
  /** The profile's id. */
  profile: string;
  count: number;
  parallel: number;
}

/**
 * The site panel, as the sidebar shows it: the site whose page it holds (the last one run), or
 * null before any, and whether it is showing. It hides, for the overview, once the user closes it.
 */
export interface PanelStatus {
  siteId: string | null;
  open: boolean;
}

/** "parked": a YOLO run's site ended at a step that needs the user, and the queue moved on. */
export type RunState = "idle" | "running" | "needs-user" | "parked" | "ready-to-submit" | "results" | "submitted" | "stopped" | "failed" | "cancelled";

export interface RunStatus {
  siteId: string;
  state: RunState;
  message: string;
  /** A test run's (Api.testSite): it stops before the site's final button, and records nothing. */
  test?: boolean;
  /**
   * The profile whose run it is, where that isn't the one the sidebar shows: another profile's
   * part of a YOLO run of several at once (docs/multi-profile-runs.md), which its rows don't show.
   */
  profile?: string;
}

/**
 * A site's last run outcome for the saved profile's email, kept across restarts (the site
 * ledger). Written when any run ends, single or YOLO. It holds no profile values.
 */
export interface SiteRecord {
  /** How the run ended, as the site list shows it: "parked" where a YOLO run set it aside. */
  state: RunState;
  /** Nothing is left to do: a YOLO run leaves the site out unless asked not to. */
  done: boolean;
  /** Why: the run's last message, profile values redacted. */
  reason: string;
  /** ISO time the run ended. */
  at: string;
  /** This email has an account on the site, made by a run or found by one. Kept once known. */
  account?: "created" | "existing";
  /** ISO time the run that made the account ("created") started: the store's emails from then on may be its welcome (welcomeOffers.ts). Kept once known. */
  signedUpAt?: string;
  /** Which saved password a run created the account with, by name only. Kept once known. */
  password?: PasswordVariant;
  /** What the site needs the user for, while it does: it is under Needs you until a run gets past it. */
  need?: Need;
  /** A prequalification a YOLO run submitted: how it came out, in the site's own words. */
  prequal?: PrequalOutcome;
  /**
   * A prequalification's last submitted check and the one before it, with what its result page
   * said about the offer (offers.ts), for the Offers board. Kept across the site's later runs, on
   * this computer and in its backup alone: nothing of it is ever sent to the backend.
   */
  offer?: OfferCheck;
  /**
   * The welcome offers the store emailed after the sign-up, and what the user marked of them
   * (src/main/welcomeOffers.ts), where the user turned Welcome offers on. Kept across the site's
   * later runs, on this computer alone (a move file carries them): a backup is made without them,
   * and nothing of them is ever sent to the backend.
   */
  welcome?: WelcomeOffer[];
  /**
   * Left out for this profile, and why, in the user's words (American Freight for a profile its
   * code never reaches): YOLO runs and Needs you pass it by, and the list shows it as skipped,
   * neither done nor with an account. Kept across runs until it is taken back.
   */
  skipped?: string;
  /**
   * Marked done by the user from Needs you (Mark all done), ISO: `done` is set, and the rest is
   * its last run's, what it needed kept, so taking the mark back (Undo) puts it under Needs you
   * again. Its next run's outcome replaces it.
   */
  markedDone?: string;
}

/** How a submitted prequalification came out: offers shown, approved, declined, or no decision yet. */
export type PrequalResult = "offers" | "approved" | "declined" | "no-decision";

export interface PrequalOutcome {
  result: PrequalResult;
  /** The site's sentence that says so, profile values redacted; empty where none did. */
  said: string;
  /**
   * What the result page said about the offer, where it showed one (adapters/offerTerms.ts). As
   * the run reports it: the saved record keeps it with its last check (SiteRecord.offer).
   */
  terms?: OfferTerms;
}

/** Each result as the site list and summaries name it. */
export const PREQUAL_RESULTS: Record<PrequalResult, string> = {
  offers: mark("Offers shown"),
  approved: mark("Approved"),
  declined: mark("Declined"),
  "no-decision": mark("No decision"),
};

/**
 * What a site needs the user for, from its hand-off's wording: a bot check, an emailed code or
 * link, a question the profile can't answer, or a page to look at (a prequalification's final
 * step, or a step the run couldn't get past).
 */
export type Need = "bot-check" | "code" | "question" | "review";

/** Needs you's groups, in the order it lists them. */
export const NEEDS: readonly Need[] = ["bot-check", "code", "question", "review"];

/** A hand-off's or parked run's reason, as one of the Needs you groups. */
export function needOf(reason: string): Need {
  if (/captcha|not a robot|verify you are human|check that you are human|bot check|bot protection|check of the browser|press (&|and) hold/i.test(reason)) return "bot-check";
  if (/\bcode\b|emailed|check your email|link in (that|the|your) email|passcode|one-time/i.test(reason)) return "code";
  if (/please choose|needs .+ filled in|no answer for|enter the loan|wants something else on this page|add (it|them) in your profile/i.test(reason)) return "question";
  return "review";
}

/** What the site needs the user for, from its record, or undefined while it needs nothing (or is done). */
export function needsYou(record: SiteRecord | undefined): Need | undefined {
  if (!record || record.done || record.account || record.skipped !== undefined) return undefined;
  // Records from before Needs you had groups: a YOLO run set it aside.
  return record.need ?? (record.state === "parked" ? needOf(record.reason) : undefined);
}

/** Normalises a question's wording for matching saved answers: "Gender *" and "gender" are one. */
export function answerKey(question: string): string {
  return question.toLowerCase().replace(/\(optional\)|\brequired\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
}

/** A site's place in a YOLO run: "skipped" for the rest of the run, as it showed a bot wall (yoloQueue.ts WALL_SKIP_REASON). */
export type YoloState = "queued" | "running" | "done" | "needs-user" | "failed" | "stopped" | "skipped";

export interface YoloSite {
  id: string;
  name: string;
  state: YoloState;
  /** Why it ended as it did: the run's last message, profile values redacted. */
  reason: string;
  /** ISO times. */
  startedAt?: string;
  endedAt?: string;
  /** While it needs you: what for. */
  need?: Need;
  /** Done as the site has the account already ("Account already exists"), for this email or this person. */
  account?: "existing";
  /**
   * Queued, but left for later: its platform won't send the address another code yet
   * (src/main/codeQuota.ts). Until when, ISO, and why. It runs later in the run if the platform
   * does before the run's other sites are through, and is left for the next run if not
   * (YoloRun.leftFor).
   */
  deferred?: { until: string; reason: string };
  /** Run again, once, by its scheduled run after it failed. */
  retried?: boolean;
  /**
   * Its platform refused its account once in this run (BigCommerce's limit on new accounts), so it
   * went back in the queue to wait for it: a second refusal leaves it under Needs you.
   */
  platformRefused?: boolean;
  /**
   * Its emailed code or link came only after its run had moved on, found by the sweep at the run's
   * end: a link is opened from the email, from `since` (ISO, when its sign-up was sent); a code's
   * site is run once more. Once only.
   */
  lateEmail?: { kind: "code" | "link"; since: string };
  /** In an Everything run: the section it is run under (a simple sign-up's is "simple"). */
  section?: SiteSection;
}

/**
 * A YOLO run: every site in one section, or in every section (EVERYTHING), run one after another.
 * Saved after every change, so it survives closing the app. It holds no profile values.
 */
export interface YoloRun {
  /** What it runs (YoloScope): a section, under the name it has always been saved with, or EVERYTHING. */
  kind: YoloScope;
  /** Started with --test-yolo: every run was a test run, and nothing was created. */
  test: boolean;
  startedAt: string;
  /** Unset while the run goes on. */
  endedAt?: string;
  /** Stop was clicked: the queue ends after the current site. */
  stopping: boolean;
  /** Why the queue stopped by itself, its sites left queued for Continue: the free trial's sign-ups used. */
  stoppedFor?: string;
  /**
   * It ended by itself with sites still queued, which the next run or a Continue takes: each is on
   * a platform that won't send the address another code, or make it another account, yet
   * (YoloSite.deferred), and a run never waits for a platform. Each such platform once, the one
   * that reopens soonest first: why it takes none now (QuotaState.cause, a message) and until
   * when, ISO.
   */
  leftFor?: Array<{ cause: string; until: string }>;
  /** The app closed before the run ended. */
  interrupted?: boolean;
  /** ISO time it was last continued after a stop or the app closing. */
  resumedAt?: string;
  /** ISO time its scheduled run ran its failed sites again. */
  retriedAt?: string;
  /** How many of its sites (its section's, or every section's) it left out as done or with an account. */
  skipped?: number;
  /** How many of its sites it takes at once, when more than one: the first in the site panel, the others beside it, unseen. */
  parallel?: number;
  /**
   * Started with other profiles' runs, at once (docs/multi-profile-runs.md): the start's time, the
   * same in each of them, so a Continue can take them up together.
   */
  group?: string;
  /**
   * A pass over the section's Needs you sites: each run waits for the user where it needs them,
   * as a single run does, instead of being set aside. Not saved: the ledger keeps its outcomes.
   */
  attended?: boolean;
  /**
   * The queue is waiting before its next site, as a site showed a bot wall, or before its failed
   * sites run once more: until when, and why. Never for a platform's limit (leftFor).
   */
  waiting?: { until: string; reason: string };
  sites: YoloSite[];
}

/** A profile's last YOLO run of a section, or of every section, with sites it didn't get to: for a Continue's confirmation. */
export interface ResumePlan {
  profile: string;
  name: string;
  /** How many sites it didn't get to. */
  left: number;
  test: boolean;
  /** Its sites at once. */
  parallel: number;
  /** The start it was one profile's part of (YoloRun.group): the profiles of one start are continued together. */
  group?: string;
}

/**
 * A YOLO run of several profiles at once (docs/multi-profile-runs.md), going on or the last this
 * session: each profile's part, its own run, in the start's order.
 */
export interface YoloGroupView {
  /**
   * Each part: once its run has ended, `needing` the sites it left under Needs you that still need
   * its profile by its ledger (Mark them done's), where main has read them.
   */
  parts: Array<{ profile: string; name: string; run: YoloRun; needing?: string[] }>;
}

/** How often a scheduled YOLO run starts: once, at the next time of day it names, or every day at it. */
export type ScheduleRepeat = "once" | "daily";

/**
 * A scheduled YOLO run (src/main/schedule.ts): at its time of day, while the app is open, a YOLO run
 * of each of its sections for each of its profiles, one after another (or each section's for all
 * its profiles at once, `together`), as one started by hand; then, once, its sites that failed
 * again. It holds no profile values.
 */
export interface Schedule {
  /** In the sidebar's order (SITE_SECTIONS). */
  sections: SiteSection[];
  /** Profile ids, in the profile menu's order. */
  profiles: string[];
  /** The time of day, "HH:MM" on a 24-hour clock, in the computer's time zone. */
  time: string;
  repeat: ScheduleRepeat;
  /**
   * How many sites each run takes at once, as the YOLO confirmation's Sites at once; with
   * `together`, the profiles' runs of a section take these between them, split evenly.
   */
  parallel: number;
  /**
   * Its profiles' runs of each section go on at the same time (docs/multi-profile-runs.md), rather
   * than one profile after another. Unset: one after another, as before there was a choice.
   */
  together?: boolean;
  /** When it was saved, ISO: it starts at the first of its times after. */
  savedAt: string;
}

/** One YOLO run of a scheduled run: a section, for a profile. */
export interface ScheduledPass {
  /** The profile's id, and its name as it was then. */
  profile: string;
  name: string;
  section: SiteSection;
  state: "queued" | "running" | "ended";
  /** Why it didn't run, or ran no site: "Every site is done.", the free trial's words. */
  note?: string;
  /** How its run left its sites, once it ran: after its failed sites were run again, as they were then. */
  done?: number;
  needsYou?: number;
  failed?: number;
  skipped?: number;
  /** How many of its failed sites were run again. */
  retried?: number;
}

/** A scheduled run: going on, or the last one, ended, missed or not started. */
export interface ScheduledRun {
  /** The time it was due, ISO. */
  dueAt: string;
  /** Unset while it goes on. */
  endedAt?: string;
  /** Stop was clicked: the run going on ends after its site, and no more start. */
  stopping?: boolean;
  /** It didn't start (the app wasn't open then, or a site was running), or it ended before its last pass: why. */
  note?: string;
  /** It didn't start: the app wasn't open at its time, or the computer was asleep. */
  missed?: boolean;
  /** Its failed sites run again at this time, ISO, while it waits for it. */
  retryAt?: string;
  /** The app closed before it ended. */
  interrupted?: boolean;
  passes: ScheduledPass[];
}

/** A phone paired with this computer, as the Phone card lists it. */
export interface PairedPhoneView {
  pairId: string;
  /** What kind of phone it is ("iPhone"), and its platform ("ios", "android", "other"). */
  label: string;
  platform: string;
  pairedAt: string;
  /** The phone app is open and connected now. */
  online: boolean;
  /** It asked to be told when a YOLO run finishes. */
  notifications: boolean;
}

/** A pairing under way, as the Phone card shows it: the code and the QR code of the phone app's address with it. */
export interface PhonePairingView {
  /** The code, as shown: "K7QM-3XRD". */
  code: string;
  /** The phone app's address with the code after its #, which the QR code holds. */
  url: string;
  /** The QR code, as an SVG path of its dark modules in a square of `size` units (its quiet zone in it). */
  qr: { path: string; size: number };
  expiresAt: string;
  /** Waiting for the phone; the phone answered and its code is being checked; paired; or not, and why. */
  phase: "waiting" | "checking" | "paired" | "failed";
  message?: string;
}

/**
 * The Phone card (src/main/phone/remote.ts): this computer's paired phones, remote control on or
 * off, and a pairing under way. Unavailable in a build with no backend; signed out, nothing to show.
 */
export interface PhoneView {
  state: "unavailable" | "signed-out" | "ready";
  /** Remote control: the paired phones may start, stop and answer runs here. */
  remote: boolean;
  pairs: PairedPhoneView[];
  /** How many phones a computer may have paired. */
  max: number;
  pairing: PhonePairingView | null;
  /** Connected to the relay, listening for its phones. */
  connected: boolean;
  /** Why the backend couldn't be asked about the phones just now, in the user's words; null while it could. */
  problem: string | null;
}

/** The scheduled run as the sidebar shows it. */
export interface ScheduleView {
  schedule: Schedule | null;
  /** When it next starts, ISO, or null for none (a once run that has run). */
  next: string | null;
  /** The one going on, or the last. */
  last: ScheduledRun | null;
  /** Whether the app opens when the user logs in to the computer, where it can (`loginItems`). */
  openAtLogin: boolean;
  loginItems: boolean;
}

/** The sites a YOLO run that has ended didn't get to, which Continue runs: queued, or stopped part way. */
export function yoloLeft(run: YoloRun): YoloSite[] {
  return run.sites.filter((s) => s.state === "queued" || s.state === "stopped");
}

/** What a YOLO run of a section, or of every section, would do, for its confirmation. */
export interface YoloPlan {
  kind: YoloScope;
  /** The sites it runs. */
  count: number;
  /** The sites it leaves out, as done or with an account, unless asked to include them. */
  done: number;
  test: boolean;
  /**
   * Of the sites it runs, those on a platform that won't send the address another code yet, by
   * platform: they run once it does, the others first.
   */
  waiting?: Array<{ platform: string; count: number; until: string }>;
  /** An Everything run's sections, in the order it runs them: each one's sites it runs, and those it leaves out as done. */
  sections?: Array<{ section: SiteSection; count: number; done: number }>;
  /** An Everything run on the free trial: it takes only the sign-ups and simple sign-ups, all the trial covers. */
  trialOnly?: boolean;
  /**
   * An Everything run's: the Hard pull applications it leaves out unless its confirmation picks them
   * (YoloStart.hardPull), those it would run and those done; unset where there are none to pick.
   */
  hardPull?: { count: number; done: number };
}

/** How many days after a full health check the app reminds the user to run another. */
export const HEALTH_DUE_DAYS = 7;

/**
 * How a site fared in a health check (src/main/healthCheck.ts): it reached its code page, create
 * button or final step ("passed"); its form changed since the last check, or it stopped on a page
 * it didn't recognise ("changed"); it didn't reach that step for another reason ("unreached");
 * it showed a bot check, a CAPTCHA or a block ("bot-check"); it asked for a texted code ("sms");
 * or it wasn't checked this time ("skipped"), as its platform won't send the test address
 * another code yet.
 */
export type HealthOutcome = "passed" | "changed" | "unreached" | "bot-check" | "sms" | "skipped";

/** A site's place in a health check. */
export interface HealthSite {
  id: string;
  name: string;
  kind: SiteInfo["kind"];
  state: "queued" | "running" | "checked";
  /** Once checked. */
  outcome?: HealthOutcome;
  /** What it reached, or why not, in words: no profile values. */
  reason: string;
  /** ISO times. */
  startedAt?: string;
  endedAt?: string;
}

/**
 * A health check: every site run once in test mode, a few at a time, stopping at its create
 * button: in the owner's internal build with its test address, at its code page too; in a
 * customer's, before any request that would send the profile's email, phone or SSN (HealthPlan.address).
 * Saved after every change. It holds no profile values.
 */
export interface HealthCheck {
  startedAt: string;
  /** Unset while it goes on. */
  endedAt?: string;
  /** Stop was clicked: no more sites start, and those running end now. */
  stopping: boolean;
  /** The app closed before it ended. */
  interrupted?: boolean;
  /** Every site, not just some (a command-line check of named sites): only a full one counts for the reminder. */
  full: boolean;
  /** How many sites it runs at once. */
  concurrency: number;
  /** The next site waits, after bot walls in a row: until when, and why. */
  waiting?: { until: string; reason: string };
  sites: HealthSite[];
}

/**
 * The health check as the sidebar shows it: the last one, whether another is due, and whether this
 * account may run one at all.
 */
export interface HealthView {
  /**
   * The owner's account or a tester's, as the backend last said (or a command-line run, which drives
   * the card itself): main starts a check for these alone, and the sidebar offers its card to them
   * alone, out of sight until its shortcut (src/renderer/health.ts, HEALTH_SHORTCUT).
   */
  offered: boolean;
  check: HealthCheck | null;
  /** When the last full check that ran to its end ended, ISO, or null for none. */
  lastFull: string | null;
  /** No full check has ended within HEALTH_DUE_DAYS. */
  due: boolean;
}

/** What a health check would do, for its confirmation. */
export interface HealthPlan {
  count: number;
  concurrency: number;
  /** About how long it takes, in minutes. */
  minutes: number;
  /**
   * The address it fills in, in place of the profile's: the owner's internal build's alone. Null
   * in a customer's, whose check fills in the profile and never sends it, so no site is asked for a code.
   */
  address: string | null;
}

/** A profile's Gmail connection that reads its sign-up codes (docs/gmail-codes.md). */
export interface GmailConnection {
  /** The saved Google OAuth client ID, or "" for none. Its secret never leaves the main process. */
  clientId: string;
  /** Whether a Gmail account is connected (a refresh token is saved). */
  connected: boolean;
  /** The connected account's address; once Google ended the connection (`ended`), the one it was. */
  account: string | null;
  /**
   * Google ended the connection: it refused the saved sign-in, as it does 7 days after connecting
   * for an app in testing mode, or the access was removed. Connecting again mends it.
   */
  ended: boolean;
  /** The address the profile signs up with, the sites' emails' address, or "" for none saved yet. */
  address: string;
  /**
   * The connected Gmail isn't `address`'s inbox: the sites' emails go to another one, so their codes
   * aren't found here, unless that address forwards to this Gmail (as the user can say: Api.gmailForwards).
   */
  mismatch: boolean;
}

/** One of the account's profiles' Gmail connection, for the sidebar's list of them. */
export interface GmailProfile extends GmailConnection {
  id: string;
  name: string;
  /** The profile the sidebar shows. */
  inUse: boolean;
  /** The sign-in waiting on Google is this profile's. */
  connecting: boolean;
}

/** The Gmail connection of the profile in use, as the sidebar sees it, with every profile's where there are several. */
export interface GmailStatus extends GmailConnection {
  /** A sign-in is waiting on Google in the browser, for the profile in use or another (`profiles`). */
  connecting: boolean;
  /** Each of the account's profiles' connection, the one in use among them, in the profile menu's order; none with one profile. */
  profiles: GmailProfile[];
}

/** How an unsubscribe the inbox cleanup asked for went: done, left to the user (and why), or failed and tried again later. */
export type UnsubscribeState = "unsubscribed" | "needs-you" | "failed";

/** One sender's unsubscribe, as the inbox cleanup card lists it under its site. */
export interface SenderUnsubscribe {
  /** The domain the sender's address is on ("email.example.com"); the address itself is never kept. */
  domain: string;
  state: UnsubscribeState;
  /** How it went through: the sender's one-click unsubscribe (RFC 8058), or its unsubscribe page. */
  how?: "one-click" | "page";
  /** Why it needs the user, or failed, in words for them. */
  why?: string;
  /** ISO time of the last try. */
  at: string;
  /** How many times it was tried: a failed one is tried again a day later, three times at most. */
  attempts: number;
}

/** One inbox cleanup: who started it, when, and what it did. */
export interface CleanupSummary {
  /** "you" for Clean up now, "schedule" for one after a scheduled run's sites. */
  by: "you" | "schedule";
  startedAt: string;
  endedAt?: string;
  /** How many sites it looked at, of `sites`. */
  checked: number;
  sites: number;
  unsubscribed: number;
  needsYou: number;
  failed: number;
  /** Why it ended early (Gmail disconnected, stopped), in words. */
  note?: string;
}

/**
 * The inbox cleanup of the profile in use (src/main/inboxCleanup.ts): whether it is on and runs
 * after scheduled runs too, the one going on, the last one, and each site's senders unsubscribed
 * from, or that need the user, for the Gmail account connected.
 */
export interface InboxCleanupView {
  on: boolean;
  withSchedule: boolean;
  /** Gmail is connected for the profile in use: nothing can be cleaned up without it. */
  connected: boolean;
  /** The cleanup going on, how many of its sites it has looked at, and whether Stop was asked. */
  going: { done: number; total: number; stopping: boolean } | null;
  last: CleanupSummary | null;
  /** The sites with a sender handled, by name. */
  sites: Array<{ id: string; name: string; senders: SenderUnsubscribe[] }>;
}

/** Welcome offers of the profile in use (src/main/welcomeOffers.ts): its setting, the check going on and the last, and the offers found. */
export interface WelcomeOffersView {
  /** The account agreed to the privacy policy that says what this reads: it can't be turned on without. */
  agreed: boolean;
  on: boolean;
  /** Gmail is connected for the profile in use: nothing can be checked without it. */
  connected: boolean;
  /** The Gmail connected where it isn't the address the profile signs up with: stores' emails don't arrive there. */
  elsewhere: { account: string; address: string } | null;
  /** The check going on: how many of its stores are done. */
  checking: { done: number; total: number } | null;
  /** When the last check ended, and why early, in words. */
  last: { at: string; note?: string } | null;
  /** Each offer with its site, and whether the app still has the site, to open. */
  offers: Array<WelcomeOffer & { site: string; listed: boolean }>;
}

/** A saved profile, as the profile card's list names it. */
export interface ProfileRef {
  /** Its folder's name, never shown. */
  id: string;
  /** The user's name for it ("Sam", "Profile 2"), unique in any case. */
  name: string;
}

/** Every saved profile, and the one in use: the only one any run, YOLO run or Gmail read uses. */
export interface ProfilesView {
  active: string;
  profiles: ProfileRef[];
  /** The profiles with details saved, by id: only they count toward the plan's people (ProfileLimit), a blank one not. */
  saved: string[];
}

/**
 * How many people's profiles the account covers (GET /me, the last answer within the offline day):
 * `max` null for any number (every plan's, the trial's and the owner's) or where it isn't known, a
 * tester's 2 or what the owner set (docs/profile-limits.md); `used`, the people the backend counts
 * on every computer of the account (null where it isn't known); `tester` for what the note at the
 * limit says (src/shared/plan.ts profileLimitNote). The backend still refuses a person past it
 * (POST /profiles/claim): this keeps one from being made.
 */
export interface ProfileLimit {
  max: number | null;
  tester: boolean;
  /** Absent in one kept by a version before it. */
  used?: number | null;
}

/**
 * A move file chosen to import (docs/moving-computers.md): its name, before the passphrase opens
 * it. Nothing of what it holds is known yet.
 */
export interface MoveFileChosen {
  file: string;
}

/** One profile of a move file, as the import's preview lists it. */
export interface MovePreviewProfile {
  name: string;
  /** Whether it carries saved values: false for a profile that was never filled in. */
  details: boolean;
  /** The sites it has an account on, those done without one, its saved site passwords and its Site questions answers. */
  accounts: number;
  done: number;
  passwords: number;
  answers: number;
  /** This computer's profile of the same name (any case), which the import keeps beside it or replaces, as chosen. */
  sameAs: string | null;
  /** Whether that one has details saved: replacing it takes nothing from the plan's people it didn't count for. */
  sameAsSaved: boolean;
  /** A backup's profile that is this computer's `sameAs` already, the same in both: nothing to choose (backupSync.ts). */
  inSync?: true;
}

/** What an opened move file would add, for the user to choose from before anything changes. */
export interface MoveImportPreview {
  file: string;
  exportedAt: string;
  profiles: MovePreviewProfile[];
  /** This computer's profiles of the account that the import keeps, with details saved: they count toward the plan's limit. */
  kept: number;
  /** Its empty profiles (never filled in, no site outcomes, no Gmail): the import takes their place. */
  empty: string[];
  /** How many profiles the plan allows. */
  limit: ProfileLimit;
}

/** What to do with a move file's profile, by its place in the preview: left out, added, or (same name) put in place of this computer's. */
export type MoveImportChoice = "skip" | "add" | "replace";

/** A profile changed on two computers before they synced, both kept (backupMerge.ts): this computer's and the other's copy, by id and name here, for the user to choose. */
export interface BackupConflictView {
  kept: ProfileRef;
  copy: ProfileRef;
  /** The computer the copy's changes came from, by its name. */
  by: string;
}

/** What the user chooses of a conflict: this computer's profile (the copy goes), the other's (it takes the copy's details and outcomes, and the copy goes), or both. */
export type BackupChoice = "kept" | "copy" | "both";

/**
 * The account's backup as this computer stands with it (docs/moving-computers.md, "Backup";
 * backupSync.ts): being asked; not to be had now, and why; none yet; one this computer isn't
 * syncing with (made on another, or stopped here); one whose passphrase is to be typed again (made
 * again elsewhere with a new one); or on, synced at a time, with what went wrong last and the
 * conflicts to choose.
 */
export type BackupView =
  | { state: "loading" }
  | { state: "unavailable"; message: string }
  | { state: "off" }
  | { state: "available"; updatedAt: string }
  | { state: "locked"; message: string }
  | { state: "on"; syncedAt: string | null; syncing: boolean; problem: string | null; conflicts: BackupConflictView[] };

/** One version of the backup, for Restore an earlier backup. */
export interface BackupVersionView {
  versionId: string;
  updatedAt: string;
  size: number;
  latest: boolean;
}

/** The profiles after an import, with what was imported, by name, for the Activity line. */
export interface MoveImported extends ProfilesView {
  added: string[];
  replaced: string[];
}

/**
 * Where a saved profile stands on the sites, for the site list's marks and the overview: the
 * sites it has an account on, and those done without one (a prequalification submitted). The
 * profile in use's comes from its ledger as it changes; the others' as last read from theirs.
 */
export interface ProfileProgress {
  id: string;
  name: string;
  accounts: string[];
  done: string[];
  /** Left out for that profile (SiteRecord.skipped). */
  skipped: string[];
}

/** The app's look: "system" follows the OS appearance as it changes. */
export type Theme = "system" | "light" | "dark";

/**
 * The background runner (a --yolo-spool runner) sharing this app's userData, as the app shows it:
 * what it is doing now, read from its spool folder, and how its last day's jobs ended. No profile
 * values: sites by id, profiles by name.
 */
export interface BackgroundView {
  /** Real runs that create accounts, or test runs. */
  mode: "create-accounts" | "test";
  startedAt: string;
  /** Why no new site starts now (this app is open), or null. */
  paused: string | null;
  /** Stopping: the sites running end, and no new one starts. */
  draining: boolean;
  running: Array<{ site: string; profile: string; startedAt: string }>;
  /** Jobs waiting to start, and why the next can't yet ("" when none wait). */
  queued: number;
  waiting: string;
  /** The jobs that ended in the last day, newest first, at most BACKGROUND_RECENT. */
  recent: Array<{ site: string; profile: string; state: YoloState; reason: string; endedAt: string }>;
  /** How the last day's jobs ended, by state. */
  today: Partial<Record<YoloState, number>>;
  /** When its state was last written. */
  updatedAt: string;
}

/** How many of the background runner's ended jobs the app lists. */
export const BACKGROUND_RECENT = 6;

/**
 * Whether the app's backend answers (src/main/api/backend.ts), for the sidebar: the environment
 * the app was built for and how its API answered, never a URL or a token. "unconfigured": the
 * build names no deployed backend; "mismatch": the API answers as another environment.
 */
export interface BackendStatus {
  environment: "dev" | "staging" | "prod" | null;
  state: "unconfigured" | "online" | "offline" | "mismatch";
  /** The backend's version, once it answered. */
  version?: string;
  /** Why it isn't online, in words. */
  detail?: string;
}

/**
 * Where the site list comes from, for the sidebar: an internal build's own sites ("bundled"), or a
 * customer build's signed catalog from the backend (src/main/api/sitesService.ts), which is being
 * loaded, ready, or not to be had now, with why in a sentence (`message`). Never a catalog's code.
 */
export interface SitesView {
  source: "bundled" | "catalog";
  state: "ready" | "loading" | "unavailable";
  message: string | null;
}

/**
 * Where the app's update stands (src/main/updates.ts): nothing to show (none: up to date, still
 * checking, or updates off), one downloading, one downloaded and ready to install on a restart
 * (`busy` while a run goes on, which the restart would cut short), or one to download by hand (the
 * Windows zip; a Mac's copy that can't replace itself, `reason` saying why).
 */
export type UpdateView =
  | { state: "none" }
  | { state: "downloading"; version: string }
  | { state: "ready"; version: string; busy: boolean }
  | { state: "available"; version: string; url: string; reason?: string };

/** The owner's notice across the top of the window (src/main/notice.ts): plain text and an https:// link, or none. */
export type NoticeView = { text: string; url: string | null } | null;

/** A version's notes (src/main/releaseNotes.ts): its date YYYY-MM-DD. */
export interface VersionNotes {
  version: string;
  date: string;
  notes: readonly string[];
}

/** What's new (src/main/whatsNew.ts): this version's notes, and those to show once as it starts, newest first. */
export interface WhatsNewView {
  version: string;
  /** The newest versions' notes up to this one, newest first (whatsNew.ts, RECENT). */
  recent: VersionNotes[];
  /** Version history: every version's notes up to this one, newest first. */
  history: VersionNotes[];
  /** Whether some of them have not shown yet: they show as the app opens. */
  unseen: boolean;
}

/**
 * Whether the backend still serves this version of the app (src/main/api/updateGate.ts): while it
 * doesn't, the Update required screen covers the window, and nothing else can be reached.
 */
export type UpdateRequiredView =
  | { required: false }
  | {
      required: true;
      /** This app's version, and the oldest the backend serves (null where its refusal didn't say). */
      version: string;
      minimumVersion: string | null;
      /** Whether Update now installs the update in place and restarts (an installed Windows app, a Mac's that can replace itself), or opens its download. */
      installs: boolean;
      /** Where Update now is, where it installs (src/main/updates.ts' InstallStep). */
      step: "idle" | "downloading" | "waiting" | "restarting" | "failed";
      /** Where it opens the download instead: why the app doesn't install it itself, where it says (a Mac's). */
      reason: string | null;
      /** The environment's installer for this computer, the screen's fallback link; null where the build has no downloads. */
      download: string | null;
    };

/**
 * The Keychain screen, a Mac's window before the app opens while the key to its saved data
 * isn't read yet (src/main/keychainScreen.ts): `ask`, macOS will ask once whether OneProfile
 * Keychain may read it, said before it does; `asking`, macOS is asking; `denied`, it was denied or
 * cancelled, with the steps to let it; `problem`, something else stopped it, said in `detail`.
 */
export interface KeychainView {
  step: "ask" | "asking" | "denied" | "problem";
  /** The keychain item holding the key, as Keychain Access lists it. */
  item: string;
  /** OneProfile Keychain's name, and the folder it is in, to add it in Keychain Access. */
  helper: string;
  folder: string;
  detail: string | null;
}

/** What the Keychain screen's page may ask of the main process (src/preload/keychain.ts). */
export interface KeychainApi {
  view(): Promise<KeychainView>;
  onView(callback: (view: KeychainView) => void): void;
  /** Reads the key, letting macOS ask: the screen's Continue and Try again. */
  ask(): Promise<KeychainView>;
  openKeychainAccess(): Promise<void>;
}

/**
 * Help improve sites, as the Account card shows it: offered in a customer build whose account
 * accepted the privacy policy that says its runs' sites' outcomes are sent (config/terms.json's
 * siteOutcomes), and whether it is on (on unless turned off on this computer).
 */
export interface ImproveSitesView {
  offered: boolean;
  on: boolean;
}

/**
 * A change to the terms of service and privacy policy that the screen asking for a new version
 * says (config/terms.json): "site-outcomes", the app tells OneProfile how each site's run ended
 * (privacy policy, "Site outcomes"); "hard-pull", the Hard pull section, whose credit applications
 * the app fills and the user submits (terms, sections 5 and 8; privacy policy, section 3);
 * "welcome-offers", Gmail read for the offers stores email, where turned on (privacy policy, section 2).
 */
export type TermsChange = "site-outcomes" | "hard-pull" | "welcome-offers";

/**
 * The OneProfile account, for the sidebar's Account card (src/main/api/authService.ts): who is signed
 * in and where a sign-up, sign-in or password reset is. Never a token, a password or a code.
 */
export interface AuthView {
  /** Whether this build has an account service to sign in to (a backend is configured). */
  available: boolean;
  /** The signed-in account's email, or null while no one is signed in. */
  email: string | null;
  /** The step a flow waits on the user for, if one is under way. */
  step: AuthStep | null;
  /** Signed in: whether the current terms are accepted, asked for now ("required"), or not known yet ("unknown"). */
  terms: "accepted" | "required" | "unknown" | null;
  /**
   * With terms asked for, what changed since the version the account last accepted, which the
   * screen asking for them says, oldest first (src/main/api/terms.ts termsChanges). Absent for a
   * first acceptance or another change.
   */
  termsChanges?: TermsChange[];
  /** The email the last flow was for, to fill the sign-in form with. */
  lastEmail: string | null;
  /** Something the user should know that no request of theirs answered: a password changed, a sign-in that ended. */
  notice: string | null;
  /** Signed in, the account's email being changed (the Account card's Change email): its step, or null with none under way. */
  emailChange: EmailChangeStep | null;
}

/**
 * A change of the signed-in account's email, as it stands: the password typed was right, and the
 * account asks for its authenticator's code too ("authenticator", asked again with both); the code
 * was emailed to the new address `email` ("code"; `sentTo` as Cognito masks it); or a new code
 * needs the password typed again, as the last proof of it is too old ("password"). Until the code
 * is entered, the account's email is as it was.
 */
export type EmailChangeStep = { kind: "authenticator"; email: string } | { kind: "code"; email: string; sentTo: string | null } | { kind: "password"; email: string };

/**
 * Whether the app opens (src/main/api/accessGate.ts): nothing of a profile, its sites, runs,
 * Activity or Gmail is shown, or answered to the window, until it is "open". "signed-out": the
 * sign-in screen; "checking": signed in, the backend being asked whether the account may use the
 * app (`problem` says so where it can't be reached, and whether it last let the account in over a day ago or never did here); "terms":
 * the current terms to accept; "plan": the account may not use the app now (its trial or plan
 * ended, a payment late), the plan step; "welcome": a new account's trial, shown once before the
 * app; "open": the app.
 */
export interface GateView {
  state: "signed-out" | "checking" | "terms" | "plan" | "welcome" | "open";
  /** Open on the backend's last answer, within the day it allows, as it can't be reached now. */
  offline: boolean;
  /** Why the screen can't go on by itself, in words: the backend can't be reached to check the account. */
  problem: string | null;
}

export type AuthStep =
  /** An account an administrator made: its own password is chosen at the first sign-in. */
  | { kind: "new-password"; email: string }
  /** An authenticator app's code, for an account that turned one on. */
  | { kind: "mfa"; email: string }
  /** The code emailed for choosing a new password; `sentTo` as Cognito masks it (s•••@e•••), or null when not known. */
  | { kind: "reset-password"; email: string; sentTo: string | null };

/**
 * The signed-in account's plan and state as GET /me said them (src/main/api/subscriptionService.ts),
 * for the Account card's line: a display of the backend's decision, which the app doesn't act on.
 * `state` is "unknown" while no one is signed in or the backend didn't say.
 */
export interface PlanView {
  state: "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELLED" | "EXPIRED" | "DISABLED" | "OWNER" | "TESTER" | "unknown";
  plan: "pro" | "run" | "business" | null;
  /** How many people's profiles the plan covers (GET /me's `profiles.max`, else `entitlements.maxProfiles`): null for any number, or where the answer doesn't say. */
  maxProfiles: number | null;
  /** The people the account has, claimed on every computer (GET /me's `profiles.used`): null where the answer doesn't say. */
  profilesUsed?: number | null;
  /** On OneProfile Run, the runs charged this month that started, what each costs, and what they were charged after promo codes and credits, in US cents: the card's count. Null on any other plan. */
  usage: { runs: number; centsPerRun: number; chargedCents?: number } | null;
  /** The owner's account (unrestricted, never billed), a tester's while its grant runs, or neither: the backend's to say, from the token's group and the account's items. */
  role: "owner" | "tester" | null;
  /** A tester's grant's end, running or over; null with none (until cancelled) or no grant. */
  testerEndsAt: string | null;
  /** The monthly price agreed for OneProfile Business, in US cents, where the owner invited the account; null otherwise. */
  businessPriceCents: number | null;
  /** When the account's Business access ends, where the owner ended it (at once, or at the paid period's end); null while they haven't, or with no invitation. */
  businessEndsAt: string | null;
  /** Whether the backend lets the account use the app. */
  allowed: boolean;
  /** Why (docs/api-contract.md, GET /me's `account.access.reason`). */
  reason: string | null;
  /** The free trial's sign-ups left, as the backend counts them; null with no trial. */
  trialSignupsLeft: number | null;
  /** How many sign-ups the trial has (30); null with no trial. */
  trialSignups: number | null;
  /** When the subscription's paid period ends (ISO 8601): its renewal, or a cancelled one's end. */
  periodEnd: string | null;
  /** Whether the subscription ends at its period's end rather than renewing. */
  cancelAtPeriodEnd: boolean;
  /** A past-due subscription's end of grace (ISO 8601): 3 days from the first failed payment. */
  graceEndsAt: string | null;
  /** The plan that follows a cancelled one at its end: Run, where the account switched to it from Pro (Pro runs to the end of the period paid for). */
  followedBy: "run" | null;
  /** How often the subscription bills: Pro (or Business) each month, Pro each year; null on Run, or with no subscription. */
  interval: "month" | "year" | null;
  /**
   * What a renewing subscription's renewals take off from the next one: a percent (100: free) or an
   * amount in US cents, until `until` (the first renewal charged in full again; null for good).
   * Null or absent with none, from a backend before discounts, and for a cancelled subscription.
   */
  discount?: { percentOff: number | null; amountOffCents: number | null; until: string | null } | null;
  /** What the next renewal (at `periodEnd`) charges, in US cents, where the subscription has a discount and Stripe said; null or absent otherwise. */
  nextChargeCents?: number | null;
}

/**
 * What a Subscribe, Switch, Resubscribe, Fix payment, Manage, Update card or Confirm payment button
 * asks for (src/main/api/upgradeService.ts): a plan bought (Stripe Checkout: Pro's, monthly or yearly, or Business's
 * subscription, or Run's card saved), a move to the other plan (a checkout of it) or Pro's move between monthly and
 * yearly (the customer portal's confirmation of it), a cancelled subscription kept,
 * the card changed, or the subscription managed (Stripe's customer portal); or a run's payment its
 * card's bank asked the customer to confirm (Stripe's page for that run).
 */
export type UpgradeAction = "subscribe" | "switch" | "resubscribe" | "fix-payment" | "manage" | "update-card" | "confirm-payment";

/**
 * What Pro's move between monthly and yearly comes to if it is made now (GET /billing/switch:
 * Stripe's preview of it, as the customer portal makes it), for the Account card's Switch to yearly
 * or Switch to monthly to say before the portal confirms it. In US cents.
 */
export interface SwitchQuoteView {
  /** The interval it moves to. */
  interval: "month" | "year";
  /** The new price's charge for its first period, from now. */
  priceCents: number;
  /** The credit for the unused part of the period paid for. */
  unusedCents: number;
  /** What is charged at once. */
  dueCents: number;
  /** What is left on the account as credit for the charges after. */
  creditCents: number;
  /** When the new period renews (ISO 8601). */
  renewsAt: string;
  /** When it was quoted (ISO 8601): the move made later credits a little less. */
  at: string;
}

/**
 * Why the last OneProfile Run run couldn't be paid for, so it didn't start (src/main/api/runService.ts),
 * for the Account card: its card refused, no card saved, or its bank asking the customer to confirm
 * the payment; with what to say and the one button that helps.
 */
export interface RunPaymentView {
  kind: "declined" | "no-card" | "authentication";
  title: string;
  text: string;
  /** Its button: the portal, to change the card; or Stripe's page for the run, to confirm its payment. */
  action: "update-card" | "confirm-payment";
}

/** Whether those buttons can do anything: in a build with no backend they show `message` in their place. */
export interface UpgradeView {
  open: boolean;
  /** What is shown in their place, or what happened when one was pressed ("Stripe Checkout opened in your browser..."). */
  message: string | null;
}

/**
 * This computer as one of the signed-in account's devices (src/main/api/deviceService.ts), for the
 * Account card: never a token.
 */
export interface DevicesView {
  /**
   * "unknown": not asked yet, signed out, or the backend didn't answer (`problem` says so);
   * "active": this computer is one of the account's devices; "limit": the plan's computers are all
   * in use, so it can't be added until one is removed; "unavailable": the account can't add a
   * computer now (its terms, or its plan's state, which the card says).
   */
  state: "unknown" | "active" | "limit" | "unavailable";
  /** The account's computers, this one marked; empty until listed. */
  devices: DeviceRow[];
  /** What the plan allows: its computers, and its removals in 30 days, with those left and when the next frees up; null for no limit (the owner's). */
  limits: { maxDevices: number | null; used: number; swapsPer30Days: number | null; swapsLeft: number | null; nextSwapAt: string | null } | null;
  /** Why the state isn't known, in words (offline), or null. */
  problem: string | null;
  /** What the user should know that their request didn't answer: a computer added or removed. */
  notice: string | null;
}

/** One of the account's computers, as the Account card lists it. */
export interface DeviceRow {
  installationId: string;
  /** The computer's name, as it gave it when it registered; "" for none. */
  label: string;
  /** Node's platform name: darwin, win32, linux. */
  platform: string;
  /** PENDING only for one left from before codes were dropped: not set up yet, as it hasn't opened the app since. */
  status: "ACTIVE" | "PENDING";
  /** Whether it is this computer. */
  current: boolean;
  /** When it last registered (the app does as it starts), ISO 8601. */
  lastSeenAt: string | null;
}

/**
 * The account's one session at a time, as this computer stands with it (src/main/api/sessionService.ts),
 * for the "In use on another computer" screen and the Account card: never a token.
 */
export interface SessionView {
  /**
   * "unknown": not asked yet, signed out, this computer not one of the account's yet, or no answer
   * (offline); "held": this computer has the session; "elsewhere": another computer has it;
   * "taken-over": another computer took it from this one.
   */
  state: "unknown" | "held" | "elsewhere" | "taken-over";
  /** The computer that has it, while another does: its name and platform as it registered, when it took it and was last seen (ISO 8601). */
  heldBy: SessionHolder | null;
  /** Whether the in-use screen shows: from when another computer is found to have the session until Cancel. */
  screen: boolean;
  /** Why the last ask didn't go through, in words, or null. */
  problem: string | null;
  /** What the user should know that their request didn't answer: the session back on this computer. */
  notice: string | null;
}

export interface SessionHolder {
  /** The computer's name, "" for none. */
  label: string;
  /** Node's platform name: darwin, win32, linux; "" for none known. */
  platform: string;
  /** When it took the session, ISO 8601, or null. */
  since: string | null;
  /** When it was last seen, ISO 8601, or null. */
  lastSeenAt: string | null;
}

/**
 * Whether the profile a run was started for is one of the plan's people (src/main/api/profileService.ts),
 * as the backend counted it: a run of one that isn't doesn't start, and the Account card offers to
 * replace a person with it (Replace this person), one of the plan's person swaps.
 */
export interface ProfileClaimView {
  /** The profile's name in the app. */
  profile: string;
  /** Its id: what Replace this person is for. */
  profileId?: string;
  /** Whether it is on the plan: claimed now or before. False: the plan's people are all others. */
  included: boolean;
  /** The plan's people claimed, and how many it allows (null: no limit, the owner's). */
  used: number;
  max: number | null;
  /** How the claim went: "swapped" where Replace this person took a person's place. */
  change?: "new" | "same" | "completed" | "corrected" | "swapped" | null;
  /** For one not included: whether a swap could take it on (a person no other profile here is to give up). */
  replaceable?: boolean;
  /** The person swaps left in 30 days (null: no limit), of how many, and when the next frees up with none left. */
  swapsLeft?: number | null;
  swapsPer30Days?: number | null;
  nextSwapAt?: string | null;
  /** A tester's account, whose people (2) it isn't one of. */
  tester?: boolean;
}

/**
 * The owner's testers (src/main/api/testerService.ts), for the Admin view's Testers panel: offered only
 * when the backend says the account is the owner's, and every action decided by it.
 */
export interface TestersView {
  /** "unknown": not asked yet, or not the owner's; "ready": listed; "offline": the backend didn't answer (`problem` says so). */
  state: "unknown" | "ready" | "offline";
  testers: TesterRow[];
  problem: string | null;
  /** What the owner should know that their request didn't answer: a tester invited, a tester cancelled. */
  notice: string | null;
  /**
   * The temporary password of the tester just invited, shown this once for the owner to copy and
   * hand on, until they close it or do anything else: kept in memory alone, never written or logged.
   */
  issued: { email: string; password: string } | null;
  /** A new tester's limits with none set, for the invite's Plan default: unknown until listed. */
  defaults?: LimitDefaults | null;
}

/** One of the owner's testers, as the card lists it. */
export interface TesterRow {
  userId: string;
  /** "" for an account no longer in the user pool. */
  email: string;
  state: "ACTIVE" | "ENDED" | "CANCELLED";
  /** Whether they signed in, or their temporary password is still unused. */
  signedIn: boolean;
  grantedAt: string;
  endsAt: string | null;
  cancelledAt: string | null;
  /** Its people and computers (docs/profile-limits.md); null from a backend before them. */
  limits: AccountLimitsView | null;
}

/** What the owner sets a limit to: a number (1 to 999), null for any number, or "plan" for the plan's (or a tester's own). */
export type LimitSetting = number | null | "plan";

/** An account's people's profiles and computers, as the owner sets them (POST /admin/accounts/{userId}/limits). */
export interface LimitSettings {
  maxProfiles: LimitSetting;
  maxDevices: LimitSetting;
}

/** What an account's limits are with none set: its plan's, or a tester's own (null: any number). */
export interface LimitDefaults {
  maxProfiles: number | null;
  maxDevices: number | null;
}

/** An account's limits as the Admin panels show them (docs/profile-limits.md): what applies, what the owner set, the defaults, and what it has. */
export interface AccountLimitsView {
  maxProfiles: number | null;
  maxDevices: number | null;
  set: LimitSettings;
  defaults: LimitDefaults;
  /** Its people, on every computer, and its computers in use. */
  profiles: number;
  computers: number;
}

/**
 * The owner's OneProfile Business accounts (src/main/api/businessService.ts), for the Admin view's
 * Business panel: offered only when the backend says the account is the owner's, and every action
 * decided by it.
 */
export interface BusinessPanelView {
  /** "unknown": not asked yet, or not the owner's; "ready": listed; "offline": the backend didn't answer (`problem` says so). */
  state: "unknown" | "ready" | "offline";
  accounts: BusinessRow[];
  problem: string | null;
  /** What the owner should know that their request didn't answer: an account invited, a price changed, access ended. */
  notice: string | null;
  /** The temporary password of the account just invited, shown this once, as a tester's: kept in memory alone, never written or logged. */
  issued: { email: string; password: string } | null;
  /** A new account's limits with none set (Business's), for the invite's Plan default: unknown until listed. */
  defaults?: LimitDefaults | null;
}

/** One of the owner's Business accounts, as the panel lists it. */
export interface BusinessRow {
  userId: string;
  /** "" for an account no longer in the user pool. */
  email: string;
  state: "INVITED" | "ACTIVE" | "PAST_DUE" | "CANCELLED";
  /** Whether they signed in, or their temporary password is still unused. */
  signedIn: boolean;
  /** The monthly price, in US cents. */
  priceCents: number;
  /** The owner's note on who it is; "" for none. */
  note: string;
  invitedAt: string;
  /** Its subscription's paid period's end, while one is on: when it renews, or (cancelled) ends. */
  periodEnd: string | null;
  /** When the owner ended its access, and when that access ends; null while they haven't. */
  endedAt: string | null;
  endsAt: string | null;
  /** Its people and computers (docs/profile-limits.md); null from a backend before them. */
  limits: AccountLimitsView | null;
}

/**
 * One of the owner's Admin figure panels (src/main/api/adminService.ts): what the backend answered
 * last, or why it couldn't be had. Offered only when the backend says the account is the owner's,
 * which it checks at every request.
 */
export interface AdminFetched<T> {
  /** "unknown": not asked yet, or not the owner's; "ready": answered; "offline": the backend didn't answer (`problem` says so), `data` the last answer, if any. */
  state: "unknown" | "ready" | "offline";
  data: T | null;
  problem: string | null;
}

/** An account's state as the Admin panels say it: its own, NEW before it accepted the terms, INVITED to a Business it hasn't subscribed to. */
export type CustomerState = "NEW" | "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELLED" | "INVITED" | "EXPIRED" | "DISABLED" | "TESTER" | "OWNER";
export const CUSTOMER_STATES: readonly CustomerState[] = ["NEW", "TRIAL", "ACTIVE", "PAST_DUE", "CANCELLED", "INVITED", "EXPIRED", "DISABLED", "TESTER", "OWNER"];

/** What an account is on, as the Admin panels say it. */
export type CustomerPlan = "trial" | "pro" | "run" | "business" | "tester" | "owner" | "none";
export const CUSTOMER_PLANS: readonly CustomerPlan[] = ["trial", "pro", "run", "business", "tester", "owner", "none"];

/** The Overview panel's figures (GET /admin/overview). */
export interface OverviewFigures {
  total: number;
  byState: Record<CustomerState, number>;
  byPlan: Record<CustomerPlan, number>;
  /** New accounts a day, the last 30 days (UTC), oldest first. */
  newAccounts: { day: string; count: number }[];
  /** What the paid subscriptions bill a month, in US cents, and how many there are. */
  monthlyCents: number;
  pro: { subscriptions: number; monthlyCents: number };
  business: { subscriptions: number; monthlyCents: number };
  /** OneProfile Run's charges this calendar month (UTC: "2026-10"). */
  run: { month: string; charges: number; chargedCents: number };
  /** Whether the amounts are Stripe's, or the backend's own prices (Stripe unreachable). */
  amountsFrom: "stripe" | "backend";
}

/** The Runs panel's figures (GET /admin/runs): what the backend records of runs, the last 30 days (UTC). */
export interface RunsFigures {
  /** Each day, oldest first: OneProfile Run's runs started, their free retries, the runs charged, and the trial's sign-ups. */
  days: { day: string; runStarted: number; runRetries: number; runCharged: number; trialSignups: number }[];
  totals: { runStarted: number; runRetries: number; runCharged: number; chargedCents: number; refunded: number; declined: number; trialSignups: number };
}

/**
 * How a site's run ended, as the app tells the backend after each site (src/main/siteOutcomes.ts,
 * POST /site-outcomes): an account made (or a prequalification or quote done), one there already,
 * a hard-pull application filled for the user to submit (ready), skipped (a bot wall, an anti-spam
 * list), failed, or under Needs you.
 */
export const SITE_OUTCOME_KINDS = ["made", "account-exists", "ready", "skipped", "failed", "needs-you"] as const;
export type SiteOutcomeKind = (typeof SITE_OUTCOME_KINDS)[number];

/**
 * Why a site's run made no account, in a word (the backend's siteOutcomes.ts PROBLEM_CATEGORIES): a
 * bot check, the connection blocked, an Access Denied page, an anti-spam list, the time limit, the
 * site unreachable, the page not as the site's file expects, an emailed code, a question, something
 * to review, or anything else.
 */
export const SITE_PROBLEMS = ["bot-check", "blocked", "access-denied", "spam-filter", "timeout", "network", "page-changed", "code", "question", "review", "error"] as const;
export type SiteProblem = (typeof SITE_PROBLEMS)[number];

/** How many of a site's runs ended each way. */
export interface SiteOutcomeCounts {
  made: number;
  exists: number;
  /** Hard-pull applications filled for the user to submit. */
  ready: number;
  skipped: number;
  failed: number;
  needsYou: number;
}

/** A site, as the Site problems panel lists it (GET /admin/runs?view=sites). */
export interface SiteProblemRow {
  siteId: string;
  /** Its name, where this app has the site; null otherwise. */
  name: string | null;
  /** Its file in the repository: src/main/sites/<siteId>.ts. */
  file: string;
  /** The last 7 days', the last 3 days', and its usual (the 27 days before those). */
  week: SiteOutcomeCounts;
  recent: SiteOutcomeCounts;
  usual: SiteOutcomeCounts;
  /** The share of its runs that worked (an account made or found, or an application filled for the user to submit): recently and usually; null for none. */
  recentRate: number | null;
  usualRate: number | null;
  /** Whether its recent runs went much worse than its usual. */
  changed: boolean;
  /** The week's problems by category, most first. */
  categories: { category: SiteProblem; count: number }[];
  /** The week's latest reasons, newest first. */
  samples: { at: string; kind: SiteOutcomeKind; category: SiteProblem; reason: string; appVersion: string; platform: string; catalog: string | null }[];
  lastProblemAt: string | null;
}

/** The Site problems panel's figures: customers' runs, or the test runs'. */
export interface SiteProblemsFigures {
  test: boolean;
  /** The first day read (UTC) and how many. */
  since: string;
  days: number;
  totals: SiteOutcomeCounts & { sites: number };
  /** The sites that changed first, the most first; then those with the week's most failures. */
  sites: SiteProblemRow[];
}

/** An account, as the Customers panel lists it. */
export interface CustomerRow {
  userId: string;
  /** "" for an account no longer in the user pool. */
  email: string;
  createdAt: string | null;
  signedIn: boolean;
  state: CustomerState;
  plan: CustomerPlan;
  computers: number;
  lastSeenAt: string | null;
  /** Its people and computers (docs/profile-limits.md); null from a backend before them. */
  limits: AccountLimitsView | null;
}

/** Where a site customers asked for stands, as the owner sets it. */
export type SiteRequestStatus = "new" | "planned" | "added" | "declined";
export const SITE_REQUEST_STATUSES: readonly SiteRequestStatus[] = ["new", "planned", "added", "declined"];

/** A site customers asked for, by its domain, as the Site requests panel lists it, with its requests. */
export interface SiteRequestRow {
  domain: string;
  name: string;
  status: SiteRequestStatus;
  count: number;
  firstAt: string;
  lastAt: string;
  requests: { userId: string; email: string; name: string; url: string; note: string; at: string }[];
}

/** The app as a problem report describes it (src/main/report.ts). */
export interface ReportApp {
  version: string;
  environment: "dev" | "staging" | "prod" | null;
  build: "internal" | "customer" | null;
  platform: "darwin" | "win32" | "linux";
  arch: string | null;
  /** The operating system's name and version: "macOS 15.6", "Windows 10.0.26100". */
  os: string | null;
}

/** One of the app's logs in a report: its file's name, its last part as sent, and whether that is all of it. */
export interface ReportLog {
  name: string;
  text: string;
  truncated: boolean;
}

/**
 * A problem report before it is sent, as the Report a problem dialog shows it: exactly what goes,
 * the note and logs as scrubbed (src/main/report.ts). The main process keeps it by `id`, so Send
 * sends what was shown and nothing the page could change.
 */
export interface ReportPreview {
  id: string;
  note: string | null;
  app: ReportApp;
  /** The account's email it is sent with; null signed out (sent with this installation's id alone). */
  account: string | null;
  logs: Array<ReportLog & { bytes: number }>;
  /** The whole report's size, in bytes. */
  bytes: number;
}

/** A problem report as the Admin view's Reports panel lists it (docs/api-contract.md, GET /admin/reports). */
export interface ReportRow {
  reportId: string;
  at: string;
  /** The account's email; "" for one sent signed out, or by an account no longer in sign-in (`signedIn` says which). */
  email: string;
  signedIn: boolean;
  version: string;
  environment: string;
  platform: string;
  os: string;
  note: string;
  bytes: number;
  logs: string[];
}

/** A problem report whole, as GET /admin/reports/{reportId} answers it: what the app sent, with who and when. */
export interface ReportDetail {
  reportId: string;
  at: string;
  /** The environment the backend that took it is. */
  received: string;
  userId: string | null;
  installationId: string | null;
  note: string;
  app: ReportApp;
  logs: ReportLog[];
}

/**
 * The account's referral link and credits, and the promo code its OneProfile Run runs are charged
 * with (src/main/api/rewardsService.ts), for the Account card: a display of GET /me's answer and of
 * what entering a code answered. The backend decides every one of them.
 */
export interface RewardsView {
  /** "unknown": not asked yet, signed out, the owner's (no referrals), or the backend didn't say. */
  state: "unknown" | "ready";
  /** The account's link to give a friend, and its code; what its referrals earned, and what is left of it. */
  referral: { code: string; link: string | null; referrals: number; earnedCents: number; creditCents: number } | null;
  /** The friend's code the account entered, and how it stands: waiting on the account's first payment, credited, or refused. */
  referredBy: { code: string; state: "PENDING" | "CREDITED" | "REFUSED" } | null;
  /** Whether a friend's code may still be entered: none entered, and no plan chosen yet. */
  canEnterCode: boolean;
  /** The promo code OneProfile Run's runs are charged with, and what it takes off, in words ("20% off your next run"); null for none. */
  promotion: { code: string; words: string } | null;
  /** Whether a promo code may be redeemed here: a OneProfile Run account with none taking anything off. Pro's and Business's are entered at checkout. */
  canRedeem: boolean;
  /** What a code entered answered, said for a while: applied, or why not. */
  notice: string | null;
}

/**
 * The owner's promo codes (src/main/api/promotionService.ts), for the Admin view's Promotions panel:
 * offered only when the backend says the account is the owner's, and every action decided by it.
 */
export interface PromotionsPanelView {
  /** "unknown": not asked yet, or not the owner's; "ready": listed; "offline": the backend didn't answer (`problem` says so). */
  state: "unknown" | "ready" | "offline";
  promotions: PromotionRow[];
  problem: string | null;
  /** What the owner should know that their request didn't answer: a code made, a code ended. */
  notice: string | null;
}

/** One of the owner's promo codes, as the panel lists it. */
export interface PromotionRow {
  id: string;
  code: string;
  percentOff: number | null;
  amountOffCents: number | null;
  duration: "once" | "repeating" | "forever";
  months: number | null;
  expiresAt: string | null;
  maxRedemptions: number | null;
  /** Every redemption: at Stripe's checkouts and for OneProfile Run's runs. */
  redemptions: number;
  state: "ACTIVE" | "EXPIRED" | "USED_UP" | "ENDED";
  createdAt: string;
}

/** A promo code as the owner asks for one: a percent or an amount off (in US cents), once or for `months`, an end and a most, if given. */
export interface NewPromotion {
  code: string;
  percentOff: number | null;
  amountOffCents: number | null;
  duration: "once" | "repeating";
  months: number | null;
  /** Its last day, as a date ("2026-12-31"): it ends as that day does, in this computer's time zone. */
  lastDay: string | null;
  maxRedemptions: number | null;
}

/** The documents the sign-up's checkbox agrees to, opened in the browser (config/terms.json). */
export type AccountDocument = "terms" | "privacy";

export interface Api {
  getProfiles(): Promise<ProfilesView>;
  /**
   * Uses profile `id` from now on, remembered across restarts: its values, Site questions, Gmail,
   * site outcomes, YOLO history and browser storage. Not while a site runs or Gmail signs in.
   */
  switchProfile(id: string): Promise<ProfilesView>;
  /** Adds a profile, blank or (`copy`) with the values of the one in use, and switches to it. */
  addProfile(name: string, copy: boolean): Promise<ProfilesView>;
  renameProfile(id: string, name: string): Promise<ProfilesView>;
  /**
   * Deletes a profile and everything kept for it, never the last one; one in use switches to
   * another first. `notice` is set when its Gmail access couldn't be revoked with Google.
   */
  deleteProfile(id: string): Promise<ProfilesView & { notice?: string }>;
  /** How many profiles the account's plan covers, as last known: Add profile waits at it. */
  profileLimit(): Promise<ProfileLimit>;
  /** Asks the backend again (GET /me, at most once a minute): a changed limit comes through onProfileLimit. */
  refreshProfileLimit(): Promise<void>;
  /** Tells `callback` each time that changes (GET /me answered, signed in or out). */
  onProfileLimit(callback: (limit: ProfileLimit) => void): void;
  /**
   * Saves the account's profiles (values, passwords, Site questions answers and site outcomes; not
   * Gmail) in one file locked with `passphrase`, typed twice, where the user picks in a save
   * dialog: the file's name, or null when the dialog was cancelled. The passphrase is never kept.
   */
  exportProfiles(passphrase: string, again: string): Promise<{ file: string; count: number } | null>;
  /** Picks a move file to import, in an open dialog: null when cancelled. */
  chooseMoveFile(): Promise<MoveFileChosen | null>;
  /** Opens the chosen file with `passphrase`: what it would add. A wrong passphrase or a changed file changes nothing. */
  unlockMoveFile(passphrase: string): Promise<MoveImportPreview>;
  /** Imports the opened file's profiles, one choice each in the preview's order, into the account's. */
  importMoveFile(choices: MoveImportChoice[]): Promise<MoveImported>;
  /** Forgets the chosen or opened file. */
  cancelMoveFile(): Promise<void>;
  /** The account's backup as this computer stands with it. */
  backupStatus(): Promise<BackupView>;
  /** The backup's standing as it changes: synced, refused, made or deleted elsewhere. */
  onBackup(callback: (view: BackupView) => void): void;
  /** Turns backup on, with a new backup locked with `passphrase` (typed twice): the account's profiles uploaded at once. */
  turnOnBackup(passphrase: string, again: string): Promise<BackupView>;
  /** Opens the account's backup with `passphrase`, to restore it here: its profiles beside this computer's. A wrong passphrase changes nothing. */
  unlockBackup(passphrase: string): Promise<MoveImportPreview>;
  /** Restores the opened backup's profiles, one choice each in the preview's order, and keeps this computer in sync with it. */
  restoreBackup(choices: MoveImportChoice[]): Promise<MoveImported>;
  /** Syncs now. */
  backUpNow(): Promise<BackupView>;
  /** The backup's versions kept, newest first. */
  backupVersions(): Promise<BackupVersionView[]>;
  /** Opens an earlier version of the backup: its profiles beside this computer's. */
  openBackupVersion(versionId: string): Promise<MoveImportPreview>;
  /** Restores the opened version's profiles as chosen; the next sync makes them the backup's. */
  restoreBackupVersion(choices: MoveImportChoice[]): Promise<MoveImported>;
  /** Forgets the backup or version opened. */
  cancelBackupRestore(): Promise<void>;
  /** This computer stops syncing; the backup stays, for the account's other computers. */
  stopBackup(): Promise<BackupView>;
  /** Deletes the backup, every version, from OneProfile's servers; every computer stops syncing. */
  deleteBackup(): Promise<BackupView>;
  /** Chooses which of a conflict's two profiles to keep (or both), by the copy's id here. */
  resolveBackupConflict(copyId: string, choice: BackupChoice): Promise<ProfilesView>;
  /** A sync changed this computer's profiles: `reload`, the one in use's values or outcomes too. */
  onProfilesSynced(callback: (view: ProfilesView, reload: boolean) => void): void;
  /** The profile editor opened or closed: a sync waits while it is open, so nothing it shows is changed under it. */
  backupEditing(editing: boolean): void;
  /** What a sync did that the user is told: profiles added, deleted or kept twice, the backup deleted elsewhere. Never logged to a file. */
  onBackupNotice(callback: (message: string, failed: boolean) => void): void;
  /** The saved profile in use, or null before its values are saved. */
  getProfile(): Promise<ProfileView | null>;
  saveProfile(input: ProfileInput): Promise<ProfileView>;
  /** The answers the other profiles here gave to the profile in use's unanswered site questions, to offer (OfferedAnswer). */
  otherSiteAnswers(): Promise<OfferedAnswer[]>;
  /** The Profile check: a profile's missing or unusable details for a run's sites, with no value of it; null with no details saved (profileCheck.ts). */
  checkProfile(ask: ProfileCheckAsk): Promise<ProfileCheck | null>;
  /** A saved SSN or password of the profile in use, for the editor's Show; "" for none. Never logged. */
  revealSecret(field: Revealable): Promise<string>;
  /** The saved profile as it changes outside the editor: a run added or turned down a site question. */
  onProfile(callback: (profile: ProfileView) => void): void;
  listSites(): Promise<SiteInfo[]>;
  /** Where the site list comes from, and why it is empty where it is. */
  sitesStatus(): Promise<SitesView>;
  /** The site list changed (a customer build's catalog loaded, replaced or gone): ask for it again. */
  onSites(callback: (view: SitesView) => void): void;
  runSite(siteId: string): Promise<void>;
  /**
   * Runs one site as a test run, in the panel: filled from the profile up to its final button and
   * never past it, with no Gmail, no charge, none of the free trial's sign-ups and nothing recorded
   * in the site's outcomes. Once it ends, its page is cleared from the panel, so nothing can be
   * sent from it.
   */
  testSite(siteId: string): Promise<void>;
  /** The run going on's latest status, or null for none. */
  currentRun(): Promise<RunStatus | null>;
  /** Continues a run waiting on the user. */
  resume(): void;
  /** Ends a run waiting on the user there, setting the site aside under Needs you. */
  skip(): void;
  /** Loads the panel's page again, for a run waiting on the user. */
  reload(): void;
  cancel(): void;
  onStatus(callback: (status: RunStatus) => void): void;
  /** What a YOLO run of a section, or of every section (EVERYTHING), would do, for its confirmation: for the profile in use, or `profile`. */
  planYolo(scope: YoloScope, profile?: string | null): Promise<YoloPlan>;
  /** The most sites a YOLO run takes at once on this computer, from its memory and processor. */
  maxParallel(): Promise<number>;
  /**
   * Starts the confirmed plan, with its done sites if `includeDone`, `parallel` sites at once (1
   * unless given); `count` must still match it. With `profiles`, a run of each of them at once,
   * each with its share (docs/multi-profile-runs.md), in place of `count` and `parallel`. An
   * Everything run takes the Hard pull applications too only with `hardPull` (YoloStart.hardPull).
   */
  startYolo(scope: YoloScope, count: number, includeDone: boolean, parallel?: number, profiles?: YoloShare[], hardPull?: boolean): Promise<void>;
  /** Continues the last YOLO run of the section, or of every section, of each profile `shares` names, with the sites it didn't get to (its share's count), its share at once. */
  resumeYolo(scope: YoloScope, shares: YoloShare[]): Promise<void>;
  /** Each saved profile's last YOLO run of the section, or of every section, with sites it didn't get to: for a Continue's confirmation. */
  resumePlans(scope: YoloScope): Promise<ResumePlan[]>;
  /** What a pass over the section's Needs you sites (those of `need`, or all with null) would do, for its confirmation. */
  planPass(section: SiteSection, need: Need | null): Promise<YoloPlan>;
  /**
   * Goes through the section's Needs you sites (those of `need`, or all with null), one at a
   * time, each waiting for the user; `count` must still match them.
   */
  startPass(section: SiteSection, need: Need | null, count: number): Promise<void>;
  /** Ends the YOLO run after the current site. */
  stopYolo(): void;
  /** Ends a YOLO run's wait before its next site now. */
  endYoloWait(): void;
  /** The latest YOLO run of each section and of every section (EVERYTHING), saved, and the run going on, if any. */
  lastYoloRuns(): Promise<YoloRun[]>;
  onYolo(callback: (run: YoloRun) => void): void;
  /** The YOLO run of several profiles at once going on, or the last (of `kind`, where given): null for none. */
  yoloGroup(kind?: YoloScope | null): Promise<YoloGroupView | null>;
  onYoloGroup(callback: (group: YoloGroupView | null) => void): void;
  /** Each site's last outcome for the saved profile's email, by site id. */
  siteLedger(): Promise<Record<string, SiteRecord>>;
  onLedger(callback: (siteId: string, record: SiteRecord) => void): void;
  /** Another profile's site outcomes changed (its part of a run of several at once): its marks are to be read again. */
  onOthersLedger(callback: () => void): void;
  /**
   * The Offers board's action: opens the prequalification `siteId`'s own page (its file's start
   * page, never a link the page names) in the user's browser. Nothing is filled or applied for.
   */
  openOfferSite(siteId: string): void;
  /**
   * Marks the sites `ids` that need profile `profile` (the one in use with null) as done by the
   * user, or with `done` false takes that back from those marked: the sites changed.
   */
  markDone(profile: string | null, ids: string[], done: boolean): Promise<string[]>;
  /** Every saved profile's progress on the sites, read from their ledgers now (ProfileProgress). */
  profileProgress(): Promise<ProfileProgress[]>;
  getGmail(): Promise<GmailStatus>;
  saveGmailClient(clientId: string, clientSecret: string): Promise<GmailStatus>;
  /**
   * Opens Google's sign-in in the browser, for the profile in use or the account's profile
   * `profile`, and resolves once it is done, failed or cancelled.
   */
  connectGmail(profile?: string): Promise<GmailStatus>;
  cancelGmailConnect(): void;
  /** Revokes the token with Google and forgets it. */
  disconnectGmail(): Promise<GmailStatus>;
  /** The profile's address forwards its mail to the Gmail connected, the user says: it isn't another inbox. */
  gmailForwards(): Promise<GmailStatus>;
  /** Opens one of the Gmail setup guide's Google pages (GMAIL_GUIDE_LINKS) in the system browser. */
  openGmailGuideLink(name: GmailGuideLink): void;
  onGmail(callback: (status: GmailStatus) => void): void;
  inboxCleanup(): Promise<InboxCleanupView>;
  /** Turns the profile's inbox cleanup on or off, and whether it runs after each scheduled run's sites too. */
  setInboxCleanup(on: boolean, withSchedule: boolean): Promise<InboxCleanupView>;
  /** Starts a cleanup now; it goes on in the main process, which pushes its progress (onInboxCleanup). */
  cleanInbox(): Promise<InboxCleanupView>;
  /** Ends the cleanup going on after the unsubscribe it is on. */
  stopInboxCleanup(): void;
  onInboxCleanup(callback: (view: InboxCleanupView) => void): void;
  /** Welcome offers of the profile in use. */
  welcomeOffers(): Promise<WelcomeOffersView>;
  /** Turns Welcome offers on for the profile in use, which checks at once, or off. */
  setWelcomeOffers(on: boolean): Promise<WelcomeOffersView>;
  /** Checks the stores' emails: as asked (Check now), or as the list opens, where the last check is an hour old. The check goes on, pushed (onWelcomeOffers). */
  checkWelcomeOffers(asked: boolean): Promise<WelcomeOffersView>;
  markWelcomeOffer(siteId: string, id: string, mark: WelcomeMark): Promise<WelcomeOffersView>;
  /** Puts an offer's code on the clipboard. */
  copyWelcomeCode(code: string): void;
  /** Opens the store's own site in the user's browser. */
  openWelcomeStore(siteId: string): void;
  onWelcomeOffers(callback: (view: WelcomeOffersView) => void): void;
  panel(): Promise<PanelStatus>;
  onPanel(callback: (panel: PanelStatus) => void): void;
  /** Shows the panel's page again, after it was closed. */
  openPanel(): void;
  /** Hides the panel, once no run is going on, showing the overview. Its page is kept. */
  closePanel(): void;
  /** How far down the stage the panel starts: the height of its header strip, in CSS pixels. */
  setPanelTop(top: number): void;
  /** Cmd+F (Ctrl+F) was pressed with the panel's page focused: the sidebar's filter takes it. */
  onFind(callback: () => void): void;
  /** The last health check and whether another is due. */
  getHealth(): Promise<HealthView>;
  planHealth(): Promise<HealthPlan>;
  /** Starts a health check of every site; `count` must still match the plan. */
  startHealth(count: number): Promise<void>;
  /** Ends the health check going on: no more sites start, and those running stop. */
  stopHealth(): void;
  onHealth(callback: (view: HealthView) => void): void;
  /** The scheduled run, its next start and the last one. */
  getSchedule(): Promise<ScheduleView>;
  /** Saves the scheduled run in place of any, from its next time on. */
  saveSchedule(schedule: Omit<Schedule, "savedAt">): Promise<ScheduleView>;
  /** Removes the scheduled run; one going on goes on. */
  removeSchedule(): Promise<ScheduleView>;
  /** Opens the app when the user logs in to the computer, or no longer. */
  setOpenAtLogin(open: boolean): Promise<ScheduleView>;
  /** Ends the scheduled run going on: its YOLO run after its sites running, and its wait to run failed sites again. */
  stopScheduled(): void;
  onSchedule(callback: (view: ScheduleView) => void): void;
  /** The Phone card: this computer's paired phones, remote control, and a pairing under way (src/main/phone/remote.ts). */
  getPhone(): Promise<PhoneView>;
  /** Starts pairing a phone: a code and a QR code to scan, for 10 minutes. */
  pairPhone(): Promise<PhoneView>;
  cancelPhonePairing(): Promise<PhoneView>;
  /** Unpairs a phone, on this computer and on the phone. */
  unpairPhone(pairId: string): Promise<PhoneView>;
  /** Turns remote control from the paired phones on or off. */
  setRemoteControl(on: boolean): Promise<PhoneView>;
  /** Tells `callback` each time the card changes: a phone paired, connected or gone, a pairing's step. */
  onPhone(callback: (view: PhoneView) => void): void;
  /** The main process changed the profile in use itself, for a scheduled run: everything shown of the last one is dropped. */
  onProfilesSwitched(callback: (view: ProfilesView) => void): void;
  /** Whether the profile editor is open: a scheduled run waits for it to close before changing profiles. */
  setEditing(editing: boolean): void;
  getTheme(): Promise<Theme>;
  /** Applies the theme at once and remembers it across restarts. */
  setTheme(theme: Theme): Promise<void>;
  /** The app's language (src/shared/i18n.ts), as the sidebar loaded: the one chosen here, else the computer's where the app has it, else English. */
  readonly language: AppLanguage;
  /** Saves the app's language for this computer, the main process's words (its menu, notifications) taking it at once: the sidebar reloads in it. */
  setLanguage(language: AppLanguage): Promise<void>;
  /** Help improve sites, the Account card's switch (src/main/improveSites.ts). */
  getImproveSites(): Promise<ImproveSitesView>;
  /** Turns Help improve sites on or off on this computer, from now on: off, the outcomes waiting are dropped. */
  setImproveSites(on: boolean): Promise<ImproveSitesView>;
  /** What went wrong in the app this session, oldest first, in words for the user: a save that failed, a record that couldn't be read. */
  warnings(): Promise<string[]>;
  onWarning(callback: (message: string) => void): void;
  /** The background runner sharing this app's userData, or null when none runs. */
  background(): Promise<BackgroundView | null>;
  /** Whether the app's backend answers: asked when called, never at start. */
  backendStatus(): Promise<BackendStatus>;
  getNotice(): Promise<NoticeView>;
  onNotice(callback: (view: NoticeView) => void): void;
  /** Opens the notice's link in the browser. */
  openNotice(): void;
  getWhatsNew(): Promise<WhatsNewView>;
  /** What's new has shown its unseen notes: they don't show again at the next start. */
  whatsNewSeen(): void;
  /** What's new is open, or closed: the site panel is hidden under it. */
  coverWhatsNew(open: boolean): void;
  /** The menu's What's new, or with `history` its Version history, was chosen. */
  onShowWhatsNew(callback: (history: boolean) => void): void;
  getUpdate(): Promise<UpdateView>;
  onUpdate(callback: (view: UpdateView) => void): void;
  /** Restarts into the downloaded update; false, and nothing happens, while a run goes on. */
  installUpdate(): Promise<boolean>;
  /** Opens the available update's download in the browser. */
  downloadUpdate(): void;
  /** Whether this version may still be used, and Update required's state. */
  getUpdateRequired(): Promise<UpdateRequiredView>;
  onUpdateRequired(callback: (view: UpdateRequiredView) => void): void;
  /** Update required's Update now: downloads and installs the update with a restart, or opens its download where the app can't install it. */
  updateNow(): Promise<void>;
  /** Update required's fallback: opens the environment's installer in the browser. */
  openInstaller(): void;
  /** The OneProfile account; signed in, whether the terms are accepted is asked of the backend once. */
  getAuth(): Promise<AuthView>;
  /** The signed-in account's plan and state, asked of the backend now ("unknown" signed out or offline). */
  getPlan(): Promise<PlanView>;
  /** Told of a plan the main process learned of without being asked: asked again after a request was refused. */
  onPlan(callback: (view: PlanView) => void): void;
  /** Whether the Subscribe, Upgrade, Fix payment and Manage buttons can do anything. */
  getUpgrade(): Promise<UpgradeView>;
  /** What such a button asks for, for `plan` where it buys one: Stripe's page, opened in the browser. */
  startUpgrade(action: UpgradeAction, plan?: "pro" | "run" | "business", interval?: "month" | "year"): Promise<UpgradeView>;
  /** What Pro's move to its other interval comes to now, for the Account card's Switch to say; null where there is none to make, or the backend couldn't say. */
  getSwitchQuote(): Promise<SwitchQuoteView | null>;
  /**
   * Makes an account, `agreed` being the terms checkbox (it must be ticked), and signs in to it: the
   * backend checks the email, and emails nothing. A friend's `referralCode`, if typed, is entered once the terms are accepted.
   */
  signUp(email: string, password: string, agreed: boolean, referralCode?: string): Promise<AuthView>;
  /** Emails the password reset's code again. */
  resendCode(): Promise<AuthView>;
  /** Signs in. The password is used for this sign-in only, never kept. */
  signIn(email: string, password: string): Promise<AuthView>;
  /** The new-password step's password, for an account an administrator made. */
  setNewPassword(password: string): Promise<AuthView>;
  /** The authenticator step's code. */
  submitMfaCode(code: string): Promise<AuthView>;
  /** Emails a code for choosing a new password. */
  forgotPassword(email: string): Promise<AuthView>;
  /** The reset step's code and new password. */
  resetPassword(code: string, password: string): Promise<AuthView>;
  /** Accepts the current terms of service and privacy policy, for the signed-in account. */
  acceptTerms(): Promise<AuthView>;
  /** Signs out here, ending the sign-in with Cognito. */
  signOut(): Promise<AuthView>;
  /** Ends the step under way, back to signed out. */
  cancelAuth(): Promise<AuthView>;
  /**
   * Changes the signed-in account's email to `email` once `password` proves it is the owner's (and
   * `code`, the authenticator's, where the account asks for one): the backend checks no other
   * account has it, and Cognito emails a code there, which confirmEmailChange takes.
   */
  startEmailChange(email: string, password: string, code: string): Promise<AuthView>;
  /** Emails the change's code again (the one before stops working): the password typed again where its proof is too old. */
  resendEmailCode(): Promise<AuthView>;
  /** The code emailed to the new address: the account's email is it from now on, and the sign-in here goes on. */
  confirmEmailChange(code: string): Promise<AuthView>;
  /** Gives the change up: the email stays as it was. */
  cancelEmailChange(): Promise<AuthView>;
  /** Opens the terms of service or privacy policy in the browser. */
  openAccountDocument(document: AccountDocument): void;
  /** The account as it changes outside a request: a sign-in that ended. */
  onAuth(callback: (view: AuthView) => void): void;
  /** Whether the app opens: the sign-in screen, the steps after it, or the app (GateView). */
  getGate(): Promise<GateView>;
  /** Told each time it changes: signed in or out, the account's plan answered, the offline day over. */
  onGate(callback: (view: GateView) => void): void;
  /** Asks the backend again whether the account may use the app: the plan step's Check again. */
  checkGate(): Promise<GateView>;
  /** Goes on from a new account's trial step to the app. */
  continueGate(): Promise<GateView>;
  /** The account's session as this computer stands with it: here, on another computer, or not known. */
  getSession(): Promise<SessionView>;
  /** Moves the session to this computer at once: the other one stops after the step it is on. A refusal throws, in words. */
  takeOverSession(): Promise<SessionView>;
  /** Closes the in-use screen (Cancel); it opens again from the Account card. */
  dismissSession(): Promise<SessionView>;
  /** Opens the in-use screen again. */
  showSession(): Promise<SessionView>;
  /** The session as it changes outside a request: another computer took it. */
  onSession(callback: (view: SessionView) => void): void;
  /** This computer as one of the signed-in account's devices: registered with the backend if it isn't yet, within the plan's computers. */
  getDevices(): Promise<DevicesView>;
  /** Removes one of the account's computers, which signs it out; within the plan's removals in 30 days. */
  removeDevice(installationId: string): Promise<DevicesView>;
  /** Saves everything the backend holds about the account as a file where the user picks (GET /account/data): its name, or null where they cancelled. A failure throws, in words. */
  downloadAccountData(): Promise<{ file: string } | null>;
  /**
   * Deletes the account (DELETE /account) once `password` proves it, and `code` (the authenticator's,
   * where the account asks for one: "code" answers that it does); then this computer's profiles of
   * it too with `removeProfiles`, or else kept for the next account signed in here. Deleted, the
   * window loads the sign-in screen again, which says so. A refusal throws, in words.
   */
  deleteAccount(password: string, code: string, removeProfiles: boolean): Promise<{ state: "deleted" | "code" }>;
  /** Told of the devices as they change outside a request. */
  onDevices(callback: (view: DevicesView) => void): void;
  /** Told whether the profile a run was started for is on the plan. */
  onProfileClaim(callback: (view: ProfileClaimView) => void): void;
  /** Replace this person: the profile `profileId`'s person takes the place of one of the plan's (a person swap). The claim after, or a refusal thrown in words. */
  replacePerson(profileId: string): Promise<ProfileClaimView>;
  /** Why the last OneProfile Run run couldn't be paid for (null once one starts), asked now. */
  getRunPayment(): Promise<RunPaymentView | null>;
  /** Told of each such problem, and of its end. */
  onRunPayment(callback: (view: RunPaymentView | null) => void): void;
  /** The owner's testers, asked of the backend now: refused there for any account but the owner's. */
  getTesters(): Promise<TestersView>;
  /** Invites a tester by email, with free Pro until `endsAt` (an ISO time), or until cancelled with null, and its people and computers: a new account's temporary password is the view's `issued`, once. */
  inviteTester(email: string, endsAt: string | null, limits: LimitSettings): Promise<TestersView>;
  /** Closes the temporary password shown: it is forgotten. */
  dismissTesterPassword(): Promise<TestersView>;
  /** Copies the temporary password shown to the clipboard (the main process holds it): false when none is shown. */
  copyTesterPassword(): Promise<boolean>;
  /** Cancels a tester: their access ends at their next request. */
  cancelTester(userId: string): Promise<TestersView>;
  /** Told of the testers as they change outside a request (signed out, they are forgotten). */
  onTesters(callback: (view: TestersView) => void): void;
  /** The owner's OneProfile Business accounts, asked of the backend now: refused there for any account but the owner's. */
  getBusiness(): Promise<BusinessPanelView>;
  /** Invites an account to OneProfile Business by email at `priceCents` a month, with the owner's note and its people and computers: a new account's temporary password is the view's `issued`, once. */
  inviteBusiness(email: string, priceCents: number, note: string, limits: LimitSettings): Promise<BusinessPanelView>;
  /** Changes a Business account's monthly price, from its next billing period. */
  changeBusinessPrice(userId: string, priceCents: number): Promise<BusinessPanelView>;
  /** Ends a Business account's access: at its paid period's end, or now. */
  endBusiness(userId: string, when: "period_end" | "now"): Promise<BusinessPanelView>;
  /** Closes the temporary password shown: it is forgotten. */
  dismissBusinessPassword(): Promise<BusinessPanelView>;
  /** Copies the temporary password shown to the clipboard (the main process holds it): false when none is shown. */
  copyBusinessPassword(): Promise<boolean>;
  /** Told of the Business accounts as they change outside a request (signed out, they are forgotten). */
  onBusiness(callback: (view: BusinessPanelView) => void): void;
  /** The owner's figures (accounts, new ones a day, revenue), asked of the backend now: refused there for any account but the owner's. */
  getAdminOverview(): Promise<AdminFetched<OverviewFigures>>;
  /** The runs the backend records, a day at a time, asked of the backend now: the owner's alone. */
  getAdminRuns(): Promise<AdminFetched<RunsFigures>>;
  /** How sites went in customers' runs (or with `test`, test runs'), asked of the backend now: the owner's alone. */
  getSiteProblems(test: boolean): Promise<AdminFetched<SiteProblemsFigures>>;
  /** Opens a site's file in the repository on GitHub, in the browser. */
  openSiteFile(siteId: string): void;
  /** Every account, asked of the backend now: the owner's alone. */
  getCustomers(): Promise<AdminFetched<CustomerRow[]>>;
  /** Sets an account's people and computers (docs/profile-limits.md): the owner's alone. A refusal throws, in words. */
  setLimits(userId: string, limits: LimitSettings): Promise<AccountLimitsView>;
  /** The sites customers asked for, by domain, asked of the backend now: the owner's alone. */
  getSiteRequests(): Promise<AdminFetched<SiteRequestRow[]>>;
  /** Marks a requested domain new, planned, added or declined: the list after, or a refusal thrown in words. */
  setSiteRequestStatus(domain: string, status: SiteRequestStatus): Promise<AdminFetched<SiteRequestRow[]>>;
  /** Suggests a site to add (any signed-in account): what to tell the user, or a refusal thrown in words. */
  suggestSite(name: string, url: string, note: string): Promise<string>;
  /** The problem reports customers sent, newest first, asked of the backend now: the owner's alone. */
  getReports(): Promise<AdminFetched<ReportRow[]>>;
  /** A problem report whole, asked of the backend now: the owner's alone. A refusal throws, in words. */
  getReport(reportId: string): Promise<ReportDetail>;
  /** Saves a problem report whole as a file the owner chooses: where it went, or null where they cancelled. A refusal throws, in words. */
  saveReport(reportId: string): Promise<string | null>;
  /**
   * A problem report for `note` as it would be sent now (signed in or not, from any screen): the
   * app, the note and the logs' last parts, scrubbed. Asked again as the note changes.
   */
  prepareReport(note: string): Promise<ReportPreview>;
  /** Sends the report prepared as `id`: what to tell the user, or a refusal thrown in words. */
  sendReport(id: string): Promise<string>;
  /** The Report a problem dialog opened or closed: the site panel, a native view, is hidden under it while it shows. */
  reportShown(open: boolean): void;
  /** The account's referral link and credits and its Run promo code, as GET /me last said them (asked now if not yet). */
  getRewards(): Promise<RewardsView>;
  /** Enters a friend's referral code, before the account chooses a plan. A refusal is the view's notice. */
  enterReferralCode(code: string): Promise<RewardsView>;
  /** Redeems a promo code for OneProfile Run's runs. A refusal is the view's notice. */
  redeemPromotion(code: string): Promise<RewardsView>;
  /** Copies the account's referral link to the clipboard: false when there is none. */
  copyReferralLink(): Promise<boolean>;
  /** Told of the rewards as GET /me answers them, and signed out. */
  onRewards(callback: (view: RewardsView) => void): void;
  /** The owner's promo codes, asked of the backend now: refused there for any account but the owner's. */
  getPromotions(): Promise<PromotionsPanelView>;
  /** Makes a promo code in Stripe. A refusal throws, in words. */
  createPromotion(request: NewPromotion): Promise<PromotionsPanelView>;
  /** Ends a promo code: no checkout or run takes it from now. */
  endPromotion(id: string): Promise<PromotionsPanelView>;
  /** Told of the promo codes as they change outside a request (signed out, they are forgotten). */
  onPromotions(callback: (view: PromotionsPanelView) => void): void;
}
