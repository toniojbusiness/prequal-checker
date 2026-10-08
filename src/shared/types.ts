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
}

/** What the sidebar is allowed to see: the SSN never leaves the main process. */
export type ProfileView = Omit<Profile, "ssn" | "accountPassword"> & { ssnLast4: string | null; hasAccountPassword: boolean };

/** An empty `ssn` or `accountPassword` keeps the stored one. */
export type ProfileInput = Omit<Profile, "ssn"> & { ssn: string };

export interface SiteInfo {
  id: string;
  name: string;
  /** A soft-pull prequalification, or a site account sign-up. */
  kind: "prequal" | "signup";
}

export type RunState = "idle" | "running" | "needs-user" | "ready-to-submit" | "results" | "submitted" | "stopped" | "failed" | "cancelled";

export interface RunStatus {
  siteId: string;
  state: RunState;
  message: string;
}

export interface Api {
  getProfile(): Promise<ProfileView | null>;
  saveProfile(input: ProfileInput): Promise<ProfileView>;
  listSites(): Promise<SiteInfo[]>;
  runSite(siteId: string): Promise<void>;
  resume(): void;
  cancel(): void;
  onStatus(callback: (status: RunStatus) => void): void;
}
