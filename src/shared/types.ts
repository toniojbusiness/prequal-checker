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
/** Whether the user has a vehicle, and how it's paid for (OneMain secures loans with one). */
export type Vehicle = "" | "paid-off" | "loan" | "leasing" | "none";
export type Gender = "" | "female" | "male" | "non-binary" | "prefer-not";
/** A name's title; "none" picks a site's "No title" option. */
export type NamePrefix = "" | "mr" | "ms" | "mrs" | "miss" | "mx" | "dr" | "none";

/** Job categories as sites list them (U.S. Bank's list); matched to a site's own wording. */
export const JOB_CATEGORIES = [
  "Accountant", "Actor/Artist/Dancer", "Administrative/Clerical/Human Resources", "Architect", "Attorney/Judge/Legal",
  "Banking/Investments", "Cashier/Clerk", "Casino/Gaming", "CEO/Executive", "Construction/Electrician/Plumbing",
  "Conv. Store Mgr/Owner", "Counselor/Psychologist", "Doctor/Dentist", "EMT/Fire/Police", "Engineer", "Farming/Agriculture",
  "Fitness/Health/Professional Sports", "Food Services/Server/Cook/Bartender", "Government Official/Politician",
  "Hair Stylist/Salon/Spa", "Homemaker", "Hospitality/Travel", "Information Technology/Software Development", "Insurance",
  "Jeweler", "Journalist", "Landscaping", "Manufacturing", "Marketing", "Mechanic/Automotive", "Military", "Musician",
  "Nurse/Medical Technician/Healthcare", "Pharmacist/Scientist", "Pilot/Flight Attendant", "Project Management",
  "Real Estate/Property Mgmt", "Religious Professionals", "Restaurant Owner", "Retail Store Owner", "Sales/Retail",
  "School/College Administration", "Student", "Social Worker", "Teacher/Professor", "Transportation", "Unemployed", "Other",
] as const;

/** An answer the user gave on a site to a multiple-choice question the profile had no field for. */
export interface SavedAnswer {
  /** The question as the site words it, normalised by answerKey(). */
  question: string;
  /** The option's text, as the site showed it. */
  answer: string;
}

export interface Profile {
  firstName: string;
  /** Optional; empty means "no middle name". */
  middleName: string;
  lastName: string;
  /** YYYY-MM-DD */
  dateOfBirth: string;
  /** 9 digits, no dashes */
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
  annualIncome: number;
  /** After-tax yearly income; null means "not set". */
  netAnnualIncome: number | null;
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
  /** Answers given on sites to questions with no field above, reused on later runs. */
  savedAnswers: SavedAnswer[];
}

/** What the sidebar is allowed to see: the SSN never leaves the main process. */
export type ProfileView = Omit<Profile, "ssn" | "accountPassword" | "securityAnswer"> & { ssnLast4: string | null; hasAccountPassword: boolean; hasSecurityAnswer: boolean };

/** An empty `ssn`, `accountPassword` or `securityAnswer` keeps the stored one. */
export type ProfileInput = Omit<Profile, "ssn"> & { ssn: string };

export interface SiteInfo {
  id: string;
  name: string;
  /** A soft-pull prequalification, or a site account sign-up. */
  kind: "prequal" | "signup";
}

/** "parked": a YOLO run's site ended at a step that needs the user, and the queue moved on. */
export type RunState = "idle" | "running" | "needs-user" | "parked" | "ready-to-submit" | "results" | "submitted" | "stopped" | "failed" | "cancelled";

export interface RunStatus {
  siteId: string;
  state: RunState;
  message: string;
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
}

/** Normalises a question's wording for matching saved answers: "Gender *" and "gender" are one. */
export function answerKey(question: string): string {
  return question.toLowerCase().replace(/\(optional\)|\brequired\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
}

/** A site's place in a YOLO run. */
export type YoloState = "queued" | "running" | "done" | "needs-user" | "failed" | "stopped";

export interface YoloSite {
  id: string;
  name: string;
  state: YoloState;
  /** Why it ended as it did: the run's last message, profile values redacted. */
  reason: string;
  /** ISO times. */
  startedAt?: string;
  endedAt?: string;
}

/**
 * A YOLO run: every site in one section run one after another. Saved after every change, so
 * it survives closing the app. It holds no profile values.
 */
export interface YoloRun {
  kind: SiteInfo["kind"];
  /** Started with --test-yolo: every run was a test run, and nothing was created. */
  test: boolean;
  startedAt: string;
  /** Unset while the run goes on. */
  endedAt?: string;
  /** Stop was clicked: the queue ends after the current site. */
  stopping: boolean;
  /** The app closed before the run ended. */
  interrupted?: boolean;
  /** ISO time it was last continued after a stop or the app closing. */
  resumedAt?: string;
  /** How many of the section's sites it left out as done or with an account. */
  skipped?: number;
  sites: YoloSite[];
}

/** The sites a YOLO run that has ended didn't get to, which Continue runs: queued, or stopped part way. */
export function yoloLeft(run: YoloRun): YoloSite[] {
  return run.sites.filter((s) => s.state === "queued" || s.state === "stopped");
}

/** What a YOLO run of a section would do, for its confirmation. */
export interface YoloPlan {
  kind: SiteInfo["kind"];
  /** The sites it runs. */
  count: number;
  /** The sites it leaves out, as done or with an account, unless asked to include them. */
  done: number;
  test: boolean;
}

/** The Gmail connection that reads sign-up codes (docs/gmail-codes.md), as the sidebar sees it. */
export interface GmailStatus {
  /** The saved Google OAuth client ID, or "" for none. Its secret never leaves the main process. */
  clientId: string;
  /** Whether a Gmail account is connected (a refresh token is saved). */
  connected: boolean;
  /** The connected account's address. */
  account: string | null;
  /** A sign-in is waiting on Google in the browser. */
  connecting: boolean;
}

/** The app's look: "system" follows the OS appearance as it changes. */
export type Theme = "system" | "light" | "dark";

export interface Api {
  getProfile(): Promise<ProfileView | null>;
  saveProfile(input: ProfileInput): Promise<ProfileView>;
  listSites(): Promise<SiteInfo[]>;
  runSite(siteId: string): Promise<void>;
  /** The run going on's latest status, or null for none. */
  currentRun(): Promise<RunStatus | null>;
  resume(): void;
  cancel(): void;
  onStatus(callback: (status: RunStatus) => void): void;
  planYolo(kind: SiteInfo["kind"]): Promise<YoloPlan>;
  /** Starts the confirmed plan, with its done sites if `includeDone`; `count` must still match it. */
  startYolo(kind: SiteInfo["kind"], count: number, includeDone: boolean): Promise<void>;
  /** Continues the section's last YOLO run with the `count` sites it didn't get to. */
  resumeYolo(kind: SiteInfo["kind"], count: number): Promise<void>;
  /** Ends the YOLO run after the current site. */
  stopYolo(): void;
  /** The latest YOLO run of each section, saved or going on. */
  lastYoloRuns(): Promise<Partial<Record<SiteInfo["kind"], YoloRun>>>;
  onYolo(callback: (run: YoloRun) => void): void;
  /** Each site's last outcome for the saved profile's email, by site id. */
  siteLedger(): Promise<Record<string, SiteRecord>>;
  onLedger(callback: (siteId: string, record: SiteRecord) => void): void;
  getGmail(): Promise<GmailStatus>;
  saveGmailClient(clientId: string, clientSecret: string): Promise<GmailStatus>;
  /** Opens Google's sign-in in the browser and resolves once it is done, failed or cancelled. */
  connectGmail(): Promise<GmailStatus>;
  cancelGmailConnect(): void;
  /** Revokes the token with Google and forgets it. */
  disconnectGmail(): Promise<GmailStatus>;
  onGmail(callback: (status: GmailStatus) => void): void;
  getTheme(): Promise<Theme>;
  /** Applies the theme at once and remembers it across restarts. */
  setTheme(theme: Theme): Promise<void>;
}
