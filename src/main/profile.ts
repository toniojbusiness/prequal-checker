import { app, safeStorage } from "electron";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { EmploymentStatus, HousingStatus, Profile, ProfileInput, ProfileView } from "../shared/types";

const HOUSING: HousingStatus[] = ["rent", "own", "other"];
const EMPLOYMENT: EmploymentStatus[] = ["employed", "self-employed", "unemployed", "retired", "student", "other"];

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
  const { ssn, ...rest } = profile;
  return { ...rest, ssnLast4: ssn ? ssn.slice(-4) : null };
}

export async function saveProfile(input: ProfileInput): Promise<Profile> {
  requireEncryption();
  const existing = await loadProfile();
  const ssn = input.ssn.replace(/\D/g, "") || existing?.ssn || "";
  const profile = validate({ ...input, ssn });
  await writeFile(profilePath(), safeStorage.encryptString(JSON.stringify(profile)), { mode: 0o600 });
  return profile;
}

function validate(p: Profile): Profile {
  const clean: Profile = {
    firstName: p.firstName.trim(),
    lastName: p.lastName.trim(),
    dateOfBirth: p.dateOfBirth.trim(),
    ssn: p.ssn,
    email: p.email.trim(),
    phone: p.phone.replace(/\D/g, ""),
    addressLine1: p.addressLine1.trim(),
    addressLine2: p.addressLine2.trim(),
    city: p.city.trim(),
    state: p.state.trim().toUpperCase(),
    zip: p.zip.trim(),
    annualIncome: Math.round(Number(p.annualIncome)),
    monthlyHousingPayment: Math.round(Number(p.monthlyHousingPayment)),
    housingStatus: p.housingStatus,
    employmentStatus: p.employmentStatus,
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
  if (!Number.isFinite(clean.monthlyHousingPayment) || clean.monthlyHousingPayment < 0) errors.push("housing payment must be a positive number");
  if (!HOUSING.includes(clean.housingStatus)) errors.push("housing status is invalid");
  if (!EMPLOYMENT.includes(clean.employmentStatus)) errors.push("employment status is invalid");
  if (errors.length) throw new Error(`Profile not saved: ${errors.join("; ")}`);
  return clean;
}
