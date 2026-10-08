import { app, safeStorage } from "electron";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BankAccounts, Education, EmploymentLength, EmploymentStatus, HousingStatus, Language, PhoneType, Profile, ProfileInput, ProfileView, YesNo } from "../shared/types";

const HOUSING: HousingStatus[] = ["rent", "own", "other"];
const EMPLOYMENT: EmploymentStatus[] = ["employed", "self-employed", "unemployed", "retired", "student", "other"];
const BANK_ACCOUNTS: BankAccounts[] = ["checking-and-savings", "checking", "savings", "none"];
const YES_NO: YesNo[] = ["yes", "no"];
const PHONE_TYPES: PhoneType[] = ["", "mobile", "home", "work"];
const LANGUAGES: Language[] = ["english", "spanish"];
const EMPLOYMENT_LENGTH: EmploymentLength[] = ["", "under-1", "1-2", "2-5", "5-plus"];
const EDUCATION: Education[] = ["", "less-than-high-school", "high-school", "some-college", "bachelors", "graduate"];

function profilePath(): string {
  return path.join(app.getPath("userData"), "profile.bin");
}

function requireEncryption(): void {
  // Never fall back to plaintext: on macOS this is backed by a Keychain-held key.
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("OS encryption is unavailable, refusing to store the profile");
  }
}

export async function loadProfile(): Promise<Profile | null> {
  if (!existsSync(profilePath())) return null;
  requireEncryption();
  const decrypted = safeStorage.decryptString(await readFile(profilePath()));
  return JSON.parse(decrypted) as Profile;
}

export function toView(profile: Profile): ProfileView {
  const { ssn, accountPassword, ...rest } = profile;
  return { ...rest, ssnLast4: ssn ? ssn.slice(-4) : null, hasAccountPassword: accountPassword !== "" };
}

export async function saveProfile(input: ProfileInput): Promise<Profile> {
  requireEncryption();
  const existing = await loadProfile();
  const ssn = input.ssn.replace(/\D/g, "") || existing?.ssn || "";
  const accountPassword = input.accountPassword || existing?.accountPassword || "";
  const profile = validateProfile({ ...input, ssn, accountPassword });
  await writeFile(profilePath(), safeStorage.encryptString(JSON.stringify(profile)), { mode: 0o600 });
  return profile;
}

/**
 * Normalises and checks a profile. Also run on stored profiles before each run,
 * since profiles saved by older versions may lack newer answers.
 */
export function validateProfile(p: Partial<Profile>): Profile {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const clean: Profile = {
    firstName: str(p.firstName),
    middleName: str(p.middleName),
    lastName: str(p.lastName),
    dateOfBirth: str(p.dateOfBirth),
    ssn: str(p.ssn),
    email: str(p.email),
    phone: str(p.phone).replace(/\D/g, ""),
    phoneType: (p.phoneType ?? "") as PhoneType,
    addressLine1: str(p.addressLine1),
    addressLine2: str(p.addressLine2),
    city: str(p.city),
    state: str(p.state).toUpperCase(),
    zip: str(p.zip),
    annualIncome: Math.round(Number(p.annualIncome)),
    netAnnualIncome: p.netAnnualIncome === null || p.netAnnualIncome === undefined || String(p.netAnnualIncome) === "" ? null : Math.round(Number(p.netAnnualIncome)),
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
  };
  const errors: string[] = [];
  if (!clean.firstName || !clean.lastName) errors.push("first and last name are required");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean.dateOfBirth) || Number.isNaN(Date.parse(clean.dateOfBirth))) errors.push("date of birth must be YYYY-MM-DD");
  if (!/^\d{9}$/.test(clean.ssn)) errors.push("SSN must be 9 digits");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean.email)) errors.push("email is invalid");
  if (!/^\d{10}$/.test(clean.phone)) errors.push("phone must be 10 digits");
  if (!clean.addressLine1 || !clean.city) errors.push("street address and city are required");
  if (!/^[A-Z]{2}$/.test(clean.state)) errors.push("state must be a 2-letter code");
  if (!/^\d{5}$/.test(clean.zip)) errors.push("ZIP must be 5 digits");
  if (!Number.isFinite(clean.annualIncome) || clean.annualIncome < 0) errors.push("annual income must be a positive number");
  if (!PHONE_TYPES.includes(clean.phoneType)) errors.push("phone type is invalid");
  if (clean.netAnnualIncome !== null && (!Number.isFinite(clean.netAnnualIncome) || clean.netAnnualIncome < 0)) errors.push("net income must be a positive number");
  if (!["", ...YES_NO].includes(clean.benefitIncome)) errors.push("answer about disability, retirement or Social Security income is invalid");
  if (!Number.isFinite(clean.monthlyHousingPayment) || clean.monthlyHousingPayment < 0) errors.push("housing payment must be a positive number");
  if (!HOUSING.includes(clean.housingStatus)) errors.push("housing status is invalid");
  if (!EMPLOYMENT.includes(clean.employmentStatus)) errors.push("employment status is invalid");
  if (!clean.occupation) errors.push("occupation is required");
  if (!EMPLOYMENT_LENGTH.includes(clean.employmentLength)) errors.push("time with current employer is invalid");
  if (!EDUCATION.includes(clean.education)) errors.push("education level is invalid");
  if (!BANK_ACCOUNTS.includes(clean.bankAccounts)) errors.push("choose which bank accounts you have");
  if (!YES_NO.includes(clean.cashAdvance)) errors.push("answer the cash advance question");
  if (!YES_NO.includes(clean.usCitizen)) errors.push("answer whether you are a U.S. citizen");
  if (!YES_NO.includes(clean.otherCitizenship)) errors.push("answer whether you have citizenship in another country");
  if (!LANGUAGES.includes(clean.preferredLanguage)) errors.push("choose a preferred language");
  if (clean.accountPassword && clean.accountPassword.length < 8) errors.push("account password must be at least 8 characters");
  if (errors.length) throw new Error(`Profile not saved: ${errors.join("; ")}`);
  return clean;
}
