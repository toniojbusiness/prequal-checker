import { mark, msg } from "../shared/i18n";
import { existsSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";
import {
  answerKey, JOB_CATEGORIES,
  type BankAccounts, type CardPreference, type Education, type EmploymentLength, type EmploymentStatus, type HousingStatus, type Language,
  type Gender, type HomeType, type IncomePeriod, type LoanPurpose, type MaritalStatus, type NamePrefix, type NameSuffix, type PetSex, type PetSize, type PetSpecies, type PhoneType, type Profile, type ProfileInput, type ProfileView, type SavedAnswer, type SiteQuestionEntry, type Vehicle, type VehicleUse, type YesNo,
} from "../shared/types";
import { addAsked, applySiteAnswers, cleanSiteQuestions, findSiteQuestion, type AskedQuestion } from "./adapters/siteAnswers";
import { updateShared, writeAtomic } from "./files";
import { profileDir, profileVault, VAULT_UNAVAILABLE, written } from "./profiles";
import { SITE_QUESTIONS_LISTED } from "./siteQuestionsListed";

const HOUSING: HousingStatus[] = ["rent", "own", "other"];
const EMPLOYMENT: EmploymentStatus[] = ["employed", "self-employed", "unemployed", "retired", "student", "other"];
const BANK_ACCOUNTS: BankAccounts[] = ["checking-and-savings", "checking", "savings", "none"];
const YES_NO: YesNo[] = ["yes", "no"];
const PHONE_TYPES: PhoneType[] = ["", "mobile", "home", "work"];
const LANGUAGES: Language[] = ["english", "spanish"];
const EMPLOYMENT_LENGTH: EmploymentLength[] = ["", "under-1", "1-2", "2-5", "5-plus"];
const EDUCATION: Education[] = ["", "less-than-high-school", "high-school", "some-college", "bachelors", "graduate"];
const CARD_PREFERENCES: CardPreference[] = ["", "cash-back", "travel", "airline", "cruise", "low-interest", "student", "building-credit", "no-preference"];
const LOAN_PURPOSES: LoanPurpose[] = ["", "debt-consolidation", "credit-card-refinancing", "home-improvement", "major-purchase", "car", "medical", "business", "moving", "vacation", "wedding", "other"];
const VEHICLES: Vehicle[] = ["", "paid-off", "loan", "leasing", "none"];
const GENDERS: Gender[] = ["", "female", "male", "non-binary", "prefer-not"];
const NAME_PREFIXES: NamePrefix[] = ["", "mr", "ms", "mrs", "miss", "mx", "dr", "none"];
const NAME_SUFFIXES: NameSuffix[] = ["", "jr", "sr", "ii", "iii", "iv", "v"];
const INCOME_PERIODS: IncomePeriod[] = ["annual", "monthly"];
const MARITAL_STATUSES: MaritalStatus[] = ["", "single", "married", "divorced", "widowed", "domestic-partner"];
const VEHICLE_USES: VehicleUse[] = ["", "commute", "pleasure", "business"];
const PET_SPECIES: PetSpecies[] = ["", "dog", "cat"];
const PET_SEXES: PetSex[] = ["", "male", "female"];
const PET_SIZES: PetSize[] = ["", "small", "medium", "large"];
const HOME_TYPES: HomeType[] = ["", "house", "townhouse", "condo", "apartment", "mobile"];

/** The profile in use's values (see profiles.ts), encrypted. */
function profilePath(): string {
  return path.join(profileDir(), "profile.bin");
}

/**
 * A saved profile that can't be read: its file is damaged, or was encrypted on another computer or
 * by another user. It is left as it is; saving the profile again keeps it beside the new one.
 */
export class UnreadableProfile extends Error {
  constructor(cause: unknown) {
    super(msg("Your saved profile couldn't be read: its file is damaged, or was saved on another computer. Nothing was changed. Click Edit and save your details to start it again; the old file is then kept beside it."), { cause });
  }
}

/** The profile as saved in `file`, or null before it is; throws UnreadableProfile for one that can't be read. */
function readStored(file: string): Profile | null {
  if (!existsSync(file)) return null;
  const data = readFileSync(file);
  try {
    const profile = JSON.parse(profileVault().decrypt(data)) as Profile;
    if (!profile || typeof profile !== "object") throw new Error("not a profile");
    return profile;
  } catch (err) {
    // Encryption unavailable (the keychain refused) is not the file's fault: that error says so.
    if ((err as { code?: unknown }).code === VAULT_UNAVAILABLE) throw err;
    throw new UnreadableProfile(err);
  }
}

/** The profile in use's values as saved, or null before they are; `file` is profilePath() unless given. */
export async function loadProfile(file = profilePath()): Promise<Profile | null> {
  return readStored(file);
}

export function toView(profile: Profile): ProfileView {
  const { ssn, accountPassword, accountPasswordNoSpecial, accountPasswordLong, accountPasswordLongSpecial, sitePasswords: _sitePasswords, securityAnswer, driversLicenseNumber, siteQuestionsListed, ...rest } = profile;
  return {
    ...rest,
    ssnLast4: ssn ? ssn.slice(-4) : null,
    // A profile saved before a field existed lacks it: that is none saved too.
    hasAccountPassword: !!accountPassword,
    hasAccountPasswordNoSpecial: !!accountPasswordNoSpecial,
    hasAccountPasswordLong: !!accountPasswordLong,
    hasAccountPasswordLongSpecial: !!accountPasswordLongSpecial,
    hasSecurityAnswer: !!securityAnswer,
    hasDriversLicenseNumber: !!driversLicenseNumber,
  };
}

/** The last of the profile's updates, which the next waits for. */
let updating: Promise<unknown> = Promise.resolve();

/**
 * Runs the profile's updates (read, change, write) one at a time: runs going on at once (a YOLO
 * run of several sites) can each save to it, and none may write over what another just saved,
 * nor over what another process (a spool runner) did, as each holds the file's lock.
 */
function oneAtATime<T>(file: string, update: () => T): Promise<T> {
  const locked = () => updateShared(file, update);
  const next = updating.then(locked, locked);
  updating = next.catch(() => undefined);
  return next;
}

export function saveProfile(input: ProfileInput): Promise<Profile> {
  // Read and written in the same profile's folder, whatever happens meanwhile.
  const file = profilePath();
  return oneAtATime(file, () => saveTo(file, input));
}

/**
 * The profile in use as saving `input` would make it, without writing anything: what its person is
 * claimed by before its details are written (docs/profile-limits.md). Throws as saving would, for
 * values that can't be saved.
 */
export async function profileToSave(input: ProfileInput): Promise<Profile> {
  const file = profilePath();
  let existing: Profile | null = null;
  try {
    existing = readStored(file);
  } catch (err) {
    if (!(err instanceof UnreadableProfile)) throw err;
  }
  return merged(existing, input);
}

function saveTo(file: string, input: ProfileInput): Profile {
  // One that can't be read is saved afresh from the editor, and kept beside it.
  let unreadable = false;
  let existing: Profile | null = null;
  try {
    existing = readStored(file);
  } catch (err) {
    if (!(err instanceof UnreadableProfile)) throw err;
    unreadable = true;
  }
  const profile = merged(existing, input);
  if (unreadable) renameSync(file, `${file}.unreadable-${Date.now()}`);
  writeProfile(profile, file);
  return profile;
}

/** `input` over the profile saved (`existing`): an empty secret keeps the saved one, and site questions are as stored. */
function merged(existing: Profile | null, input: ProfileInput): Profile {
  const ssn = input.ssn.replace(/\D/g, "") || existing?.ssn || "";
  const accountPassword = input.accountPassword || existing?.accountPassword || "";
  const accountPasswordNoSpecial = input.accountPasswordNoSpecial || existing?.accountPasswordNoSpecial || "";
  const accountPasswordLong = input.accountPasswordLong || existing?.accountPasswordLong || "";
  const accountPasswordLongSpecial = input.accountPasswordLongSpecial || existing?.accountPasswordLongSpecial || "";
  const securityAnswer = input.securityAnswer || existing?.securityAnswer || "";
  const driversLicenseNumber = input.driversLicenseNumber || existing?.driversLicenseNumber || "";
  // As stored, not as the editor opened them: a run can add some meanwhile.
  const siteQuestions = applySiteAnswers(existing?.siteQuestions ?? [], Array.isArray(input.siteAnswers) ? input.siteAnswers : []);
  const { siteAnswers: _, ...rest } = input;
  return validateProfile({ ...rest, ssn, accountPassword, accountPasswordNoSpecial, accountPasswordLong, accountPasswordLongSpecial, sitePasswords: existing?.sitePasswords ?? {}, securityAnswer, driversLicenseNumber, siteQuestions, siteQuestionsListed: existing?.siteQuestionsListed ?? 0 });
}

/** Written whole or not at all. */
function writeProfile(profile: Profile, file: string): void {
  writeAtomic(file, profileVault().encrypt(JSON.stringify(profile)));
  written();
}

/** Remembers the user's answer to a site question the profile has no field for. */
export function rememberAnswer(question: string, answer: string): Promise<void> {
  const file = profilePath();
  return oneAtATime(file, () => {
    const stored = readStored(file);
    if (!stored) return;
    const profile = validateProfile(stored);
    const key = answerKey(question);
    if (!key || !answer.trim()) return;
    profile.savedAnswers = [...profile.savedAnswers.filter((s) => s.question !== key), { question: key, answer: answer.trim() }];
    writeProfile(profile, file);
  });
}

/**
 * Adds questions a site asked that the profile couldn't answer, or saved answers it turned down,
 * to the profile's site questions. Returns the saved profile, or null without one.
 */
export function recordSiteQuestions(site: string, siteName: string, asked: AskedQuestion[]): Promise<Profile | null> {
  const file = profilePath();
  return oneAtATime(file, () => {
    const stored = readStored(file);
    if (!stored || !asked.length) return null;
    const profile = validateProfile(stored);
    profile.siteQuestions = addAsked(profile.siteQuestions, site, siteName, asked, new Date().toISOString());
    writeProfile(profile, file);
    return profile;
  });
}

/**
 * Answers a site's question from the option the user picked on the site itself, during a
 * hand-off, where it is one of the site questions; or (`control` "text" too) as the user answered
 * it from their paired phone (src/main/phone/remote.ts). Returns the saved profile, or null if unchanged.
 */
export function answerSiteQuestion(site: string, question: string, answer: string, control: SiteQuestionEntry["control"] = "choice"): Promise<Profile | null> {
  const file = profilePath();
  return oneAtATime(file, () => {
    const stored = readStored(file);
    if (!stored || !answer.trim()) return null;
    const profile = validateProfile(stored);
    const entry = findSiteQuestion(profile.siteQuestions.filter((e) => e.site === site), question, control);
    if (!entry) return null;
    entry.answer = answer.trim();
    delete entry.rejected;
    writeProfile(profile, file);
    return profile;
  });
}

/**
 * Normalises and checks a profile. Also run on stored profiles before each run,
 * since profiles saved by older versions may lack newer answers.
 */
export function validateProfile(p: Partial<Profile>): Profile {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  // An optional whole number: empty, null or missing is "not set".
  const optNum = (v: unknown) => (v === null || v === undefined || String(v).trim() === "" ? null : Math.round(Number(v)));
  const clean: Profile = {
    firstName: str(p.firstName),
    middleName: str(p.middleName),
    lastName: str(p.lastName),
    // Profiles saved before these were added have no suffix, and show income yearly.
    nameSuffix: (p.nameSuffix ?? "") as NameSuffix,
    dateOfBirth: str(p.dateOfBirth),
    ssn: str(p.ssn),
    email: str(p.email),
    username: str(p.username),
    phone: str(p.phone).replace(/\D/g, ""),
    phoneType: (p.phoneType ?? "") as PhoneType,
    addressLine1: str(p.addressLine1),
    addressLine2: str(p.addressLine2),
    city: str(p.city),
    state: str(p.state).toUpperCase(),
    zip: str(p.zip),
    annualIncome: Math.round(Number(p.annualIncome)),
    netAnnualIncome: p.netAnnualIncome === null || p.netAnnualIncome === undefined || String(p.netAnnualIncome) === "" ? null : Math.round(Number(p.netAnnualIncome)),
    incomePeriod: (p.incomePeriod ?? "annual") as IncomePeriod,
    netIncomePeriod: (p.netIncomePeriod ?? "annual") as IncomePeriod,
    benefitIncome: (p.benefitIncome ?? "") as "" | YesNo,
    monthlyHousingPayment: Math.round(Number(p.monthlyHousingPayment)),
    housingStatus: p.housingStatus as HousingStatus,
    employmentStatus: p.employmentStatus as EmploymentStatus,
    occupation: str(p.occupation),
    employmentLength: (p.employmentLength ?? "") as EmploymentLength,
    education: (p.education ?? "") as Education,
    bankAccounts: p.bankAccounts as BankAccounts,
    cashAdvance: p.cashAdvance as YesNo,
    usCitizen: p.usCitizen as YesNo,
    otherCitizenship: p.otherCitizenship as YesNo,
    preferredLanguage: p.preferredLanguage as Language,
    // Not trimmed: spaces can be part of a password.
    accountPassword: typeof p.accountPassword === "string" ? p.accountPassword : "",
    // Profiles saved before these were added have neither.
    accountPasswordNoSpecial: typeof p.accountPasswordNoSpecial === "string" ? p.accountPasswordNoSpecial : "",
    accountPasswordLong: typeof p.accountPasswordLong === "string" ? p.accountPasswordLong : "",
    accountPasswordLongSpecial: typeof p.accountPasswordLongSpecial === "string" ? p.accountPasswordLongSpecial : "",
    // Not trimmed either; only a site id with a password kept.
    sitePasswords: Object.fromEntries(Object.entries(p.sitePasswords && typeof p.sitePasswords === "object" ? p.sitePasswords : {}).filter(([site, password]) => site !== "" && typeof password === "string" && password !== "")),
    namePrefix: (p.namePrefix ?? "") as NamePrefix,
    gender: (p.gender ?? "") as Gender,
    monthlyExpenses: p.monthlyExpenses === null || p.monthlyExpenses === undefined || String(p.monthlyExpenses) === "" ? null : Math.round(Number(p.monthlyExpenses)),
    jobCategory: str(p.jobCategory),
    employerName: str(p.employerName),
    employerPhone: str(p.employerPhone).replace(/\D/g, ""),
    student: (p.student ?? "") as "" | YesNo,
    creditRepair: (p.creditRepair ?? "") as "" | YesNo,
    cardPreference: (p.cardPreference ?? "") as CardPreference,
    balanceTransfer: (p.balanceTransfer ?? "") as "" | YesNo,
    loanAmount: p.loanAmount === null || p.loanAmount === undefined || String(p.loanAmount) === "" ? null : Math.round(Number(p.loanAmount)),
    loanPurpose: (p.loanPurpose ?? "") as LoanPurpose,
    vehicle: (p.vehicle ?? "") as Vehicle,
    politicallyExposed: (p.politicallyExposed ?? "") as "" | YesNo,
    securityQuestion: str(p.securityQuestion),
    securityAnswer: str(p.securityAnswer),
    agreeToTerms: (p.agreeToTerms ?? "") as "" | YesNo,
    contactConsent: (p.contactConsent ?? "") as "" | YesNo,
    // Profiles saved before the quote fields have none of them.
    driversLicenseNumber: str(p.driversLicenseNumber).replace(/\s+/g, "").toUpperCase(),
    driversLicenseState: str(p.driversLicenseState).toUpperCase(),
    driversLicenseIssued: str(p.driversLicenseIssued),
    driversLicenseExpires: str(p.driversLicenseExpires),
    maritalStatus: (p.maritalStatus ?? "") as MaritalStatus,
    currentlyInsured: (p.currentlyInsured ?? "") as "" | YesNo,
    vehicleYear: optNum(p.vehicleYear),
    vehicleMake: str(p.vehicleMake),
    vehicleModel: str(p.vehicleModel),
    vehicleVin: str(p.vehicleVin).toUpperCase(),
    vehicleAnnualMiles: optNum(p.vehicleAnnualMiles),
    vehicleUse: (p.vehicleUse ?? "") as VehicleUse,
    petName: str(p.petName),
    petSpecies: (p.petSpecies ?? "") as PetSpecies,
    petBreed: str(p.petBreed),
    petAge: optNum(p.petAge),
    petSex: (p.petSex ?? "") as PetSex,
    petNeutered: (p.petNeutered ?? "") as "" | YesNo,
    petSize: (p.petSize ?? "") as PetSize,
    petConditions: (p.petConditions ?? "") as "" | YesNo,
    homeType: (p.homeType ?? "") as HomeType,
    homeYearBuilt: optNum(p.homeYearBuilt),
    homeSquareFeet: optNum(p.homeSquareFeet),
    heightFeet: optNum(p.heightFeet),
    heightInches: optNum(p.heightInches),
    weightPounds: optNum(p.weightPounds),
    tobaccoUse: (p.tobaccoUse ?? "") as "" | YesNo,
    healthConditions: (p.healthConditions ?? "") as "" | YesNo,
    savedAnswers: Array.isArray(p.savedAnswers)
      ? p.savedAnswers.filter((s): s is SavedAnswer => typeof s?.question === "string" && typeof s?.answer === "string" && s.question !== "" && s.answer !== "")
      : [],
    siteQuestions: cleanSiteQuestions(p.siteQuestions),
    siteQuestionsListed: Number.isInteger(p.siteQuestionsListed) ? p.siteQuestionsListed! : 0,
  };
  // Questions known ahead of time, added once per version of the list.
  if (clean.siteQuestionsListed < SITE_QUESTIONS_LISTED.version) {
    for (const q of SITE_QUESTIONS_LISTED.questions) {
      if (findSiteQuestion(clean.siteQuestions.filter((e) => e.site === q.site), q.question, q.control)) continue;
      clean.siteQuestions.push({ ...q, options: [...q.options] });
    }
    clean.siteQuestionsListed = SITE_QUESTIONS_LISTED.version;
  }
  const errors: string[] = [];
  if (!clean.firstName || !clean.lastName) errors.push(msg("first and last name are required"));
  // Both optional: a site that needs one stops, saying so (adapters/questions.ts missingFor).
  if (clean.dateOfBirth && (!/^\d{4}-\d{2}-\d{2}$/.test(clean.dateOfBirth) || Number.isNaN(Date.parse(clean.dateOfBirth)))) errors.push(msg("date of birth must be YYYY-MM-DD"));
  if (clean.ssn && !/^\d{9}$/.test(clean.ssn)) errors.push(msg("SSN must be 9 digits"));
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean.email)) errors.push(msg("email is invalid"));
  if (!/^\d{10}$/.test(clean.phone)) errors.push(msg("phone must be 10 digits"));
  if (/\s/.test(clean.username)) errors.push(msg("username can't contain spaces"));
  if (!clean.addressLine1 || !clean.city) errors.push(msg("street address and city are required"));
  if (!/^[A-Z]{2}$/.test(clean.state)) errors.push(msg("state must be a 2-letter code"));
  if (!/^\d{5}$/.test(clean.zip)) errors.push(msg("ZIP must be 5 digits"));
  if (!Number.isFinite(clean.annualIncome) || clean.annualIncome < 0) errors.push(msg("annual income must be a positive number"));
  if (!PHONE_TYPES.includes(clean.phoneType)) errors.push(msg("phone type is invalid"));
  if (clean.netAnnualIncome !== null && (!Number.isFinite(clean.netAnnualIncome) || clean.netAnnualIncome < 0)) errors.push(msg("net income must be a positive number"));
  if (!["", ...YES_NO].includes(clean.benefitIncome)) errors.push(msg("answer about disability, retirement or Social Security income is invalid"));
  if (!Number.isFinite(clean.monthlyHousingPayment) || clean.monthlyHousingPayment < 0) errors.push(msg("housing payment must be a positive number"));
  if (!HOUSING.includes(clean.housingStatus)) errors.push(msg("housing status is invalid"));
  if (!EMPLOYMENT.includes(clean.employmentStatus)) errors.push(msg("employment status is invalid"));
  if (!clean.occupation) errors.push(msg("occupation is required"));
  if (!EMPLOYMENT_LENGTH.includes(clean.employmentLength)) errors.push(msg("time with current employer is invalid"));
  if (!EDUCATION.includes(clean.education)) errors.push(msg("education level is invalid"));
  if (!BANK_ACCOUNTS.includes(clean.bankAccounts)) errors.push(msg("choose which bank accounts you have"));
  if (!YES_NO.includes(clean.cashAdvance)) errors.push(msg("answer the cash advance question"));
  if (!YES_NO.includes(clean.usCitizen)) errors.push(msg("answer whether you are a U.S. citizen"));
  if (!YES_NO.includes(clean.otherCitizenship)) errors.push(msg("answer whether you have citizenship in another country"));
  if (!LANGUAGES.includes(clean.preferredLanguage)) errors.push(msg("choose a preferred language"));
  if (clean.accountPassword && clean.accountPassword.length < 8) errors.push(msg("account password must be at least 8 characters"));
  if (clean.accountPasswordNoSpecial && !/^[A-Za-z0-9]{8,}$/.test(clean.accountPasswordNoSpecial)) errors.push(msg("password without special characters must be at least 8 letters and digits, with nothing else"));
  if (clean.accountPasswordLong && clean.accountPasswordLong.length < 16) errors.push(msg("long password must be at least 16 characters"));
  if (clean.accountPasswordLongSpecial && !(clean.accountPasswordLongSpecial.length >= 15 && /[!@#$%^&*]/.test(clean.accountPasswordLongSpecial))) {
    errors.push(msg("long password with a special character must be at least 15 characters with at least one of !@#$%^&*"));
  }
  const optionalYesNo = { student: mark("student"), creditRepair: mark("credit repair"), balanceTransfer: mark("balance transfer"), politicallyExposed: mark("political official"), agreeToTerms: mark("terms"), contactConsent: mark("calls and texts") } as const;
  for (const [key, name] of Object.entries(optionalYesNo)) {
    if (!["", ...YES_NO].includes(clean[key as keyof typeof optionalYesNo])) errors.push(msg("answer about {@name} is invalid", { name }));
  }
  if (clean.jobCategory && !(JOB_CATEGORIES as readonly string[]).includes(clean.jobCategory)) errors.push(msg("job category is invalid"));
  if (clean.employerPhone && !/^\d{10}$/.test(clean.employerPhone)) errors.push(msg("employer phone must be 10 digits"));
  if (!CARD_PREFERENCES.includes(clean.cardPreference)) errors.push(msg("kind of card is invalid"));
  if (clean.loanAmount !== null && (!Number.isFinite(clean.loanAmount) || clean.loanAmount <= 0)) errors.push(msg("loan amount must be a positive number"));
  if (!LOAN_PURPOSES.includes(clean.loanPurpose)) errors.push(msg("loan purpose is invalid"));
  if (!VEHICLES.includes(clean.vehicle)) errors.push(msg("vehicle answer is invalid"));
  if (!NAME_PREFIXES.includes(clean.namePrefix)) errors.push(msg("title is invalid"));
  if (!NAME_SUFFIXES.includes(clean.nameSuffix)) errors.push(msg("suffix is invalid"));
  if (!INCOME_PERIODS.includes(clean.incomePeriod) || !INCOME_PERIODS.includes(clean.netIncomePeriod)) errors.push(msg("income period is invalid"));
  if (!GENDERS.includes(clean.gender)) errors.push(msg("gender is invalid"));
  if (clean.monthlyExpenses !== null && (!Number.isFinite(clean.monthlyExpenses) || clean.monthlyExpenses < 0)) errors.push(msg("monthly expenses must be a positive number"));
  const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
  if (clean.driversLicenseNumber && !/^[A-Z0-9-]{4,20}$/.test(clean.driversLicenseNumber)) errors.push(msg("driver's license number must be 4 to 20 letters and digits"));
  if (clean.driversLicenseState && !/^[A-Z]{2}$/.test(clean.driversLicenseState)) errors.push(msg("license state must be a 2-letter code"));
  if (clean.driversLicenseIssued && !isDate(clean.driversLicenseIssued)) errors.push(msg("license issue date must be YYYY-MM-DD"));
  if (clean.driversLicenseExpires && !isDate(clean.driversLicenseExpires)) errors.push(msg("license expiration date must be YYYY-MM-DD"));
  if (!MARITAL_STATUSES.includes(clean.maritalStatus)) errors.push(msg("marital status is invalid"));
  if (!["", ...YES_NO].includes(clean.currentlyInsured)) errors.push(msg("answer about current insurance is invalid"));
  if (clean.vehicleYear !== null && !(Number.isFinite(clean.vehicleYear) && clean.vehicleYear >= 1900 && clean.vehicleYear <= 2100)) errors.push(msg("vehicle year must be a 4-digit year"));
  if (clean.vehicleVin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(clean.vehicleVin)) errors.push(msg("VIN must be 17 letters and digits"));
  if (!VEHICLE_USES.includes(clean.vehicleUse)) errors.push(msg("vehicle use is invalid"));
  if (!PET_SPECIES.includes(clean.petSpecies)) errors.push(msg("pet species is invalid"));
  if (!PET_SEXES.includes(clean.petSex)) errors.push(msg("pet sex is invalid"));
  if (!HOME_TYPES.includes(clean.homeType)) errors.push(msg("home type is invalid"));
  if (clean.homeYearBuilt !== null && !(Number.isFinite(clean.homeYearBuilt) && clean.homeYearBuilt >= 1700 && clean.homeYearBuilt <= 2100)) errors.push(msg("year built must be a 4-digit year"));
  if (!["", ...YES_NO].includes(clean.tobaccoUse)) errors.push(msg("answer about tobacco is invalid"));
  if (!PET_SIZES.includes(clean.petSize)) errors.push(msg("pet size is invalid"));
  for (const [key, name] of [["petNeutered", mark("spayed or neutered")], ["petConditions", mark("the pet's conditions")], ["healthConditions", mark("medical conditions")]] as const) {
    if (!["", ...YES_NO].includes(clean[key])) errors.push(msg("answer about {@name} is invalid", { name }));
  }
  for (const [key, name] of [["vehicleAnnualMiles", mark("yearly miles")], ["petAge", mark("pet's age")], ["homeSquareFeet", mark("square feet")], ["heightFeet", mark("height (feet)")], ["heightInches", mark("height (inches)")], ["weightPounds", mark("weight")]] as const) {
    const v = clean[key];
    if (v !== null && (!Number.isFinite(v) || v < 0)) errors.push(msg("{@name} must be a positive number", { name }));
  }
  if (errors.length) throw new Error(`Profile not saved: ${errors.join("; ")}`);
  return clean;
}
