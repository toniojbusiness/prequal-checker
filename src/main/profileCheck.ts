import type { CheckedField, ProfileCheck, ProfileCheckItem } from "../shared/profileCheck";
import { needsYou, PASSWORD_FIELDS, PASSWORD_VARIANTS, siteQuestionKey, type Profile, type SiteInfo, type SiteQuestionEntry, type SiteRecord } from "../shared/types";
import { passwordsOf, ruleFromMessage } from "./adapters/passwords";
import { ageOn, classify, missingFor, stateName, type Control, type FieldInfo, type Question } from "./adapters/questions";
import { validateProfile } from "./profile";

/**
 * The Profile check (docs/profile-check.md): which of a profile's details are missing or unusable
 * for the sites of a run, worked out without loading any site, from what the app already knows:
 *
 * 1. Its own check of a saved profile (validateProfile), which every run starts with: a profile
 *    that fails it runs no site at all.
 * 2. What a site's kind says for certain (KIND_ASKS): a credit check runs on the SSN and date of
 *    birth, and a sign-up types a saved account password.
 * 3. The profile's unanswered site questions that a run of the site asked.
 * 4. The profile's own past results (the site ledger): a site left under Needs you for a question,
 *    whose reason names what the profile had no answer for, read with the filler's own questions
 *    (adapters/questions.ts) and counted only while the profile still has no answer.
 *
 * It reads the profile's values to judge them and gives back only which details and how many
 * sites: never a value, and nothing here is logged.
 */

/** A site of the run, as the check needs it. */
export type CheckedSite = Pick<SiteInfo, "id" | "kind">;

/**
 * A made-up person whose every detail is set and passes the app's own check: one saved detail at
 * a time is put in their place to see whether it alone fails (failsAlone), and their details stand
 * in for a profile's unset ones to find which a question is answered from (answeredFrom). No
 * value of it is ever saved, typed or shown.
 */
const SAMPLE = {
  firstName: "Sam", middleName: "Lee", lastName: "Sample", nameSuffix: "jr", dateOfBirth: "1990-01-01", ssn: "", email: "sam@example.com", username: "samsample",
  phone: "2175550100", phoneType: "mobile", addressLine1: "1 Example Street", addressLine2: "Apt 2", city: "Springfield", state: "IL", zip: "62701",
  annualIncome: 50000, netAnnualIncome: 40000, incomePeriod: "annual", netIncomePeriod: "annual", benefitIncome: "no", monthlyHousingPayment: 1000,
  housingStatus: "rent", employmentStatus: "employed", occupation: "Teacher", employmentLength: "2-5", education: "bachelors", bankAccounts: "checking",
  cashAdvance: "no", usCitizen: "yes", otherCitizenship: "no", preferredLanguage: "english",
  accountPassword: "Sample-pass-1", accountPasswordNoSpecial: "", accountPasswordLong: "", accountPasswordLongSpecial: "", sitePasswords: {},
  namePrefix: "mx", gender: "prefer-not", monthlyExpenses: 500, jobCategory: "Teacher/Professor", employerName: "Example School", employerPhone: "2175550101",
  student: "no", creditRepair: "no", cardPreference: "no-preference", balanceTransfer: "no", loanAmount: 5000, loanPurpose: "other", vehicle: "none",
  politicallyExposed: "no", securityQuestion: "first pet", securityAnswer: "Sample", agreeToTerms: "yes", contactConsent: "no",
  driversLicenseNumber: "S12345678", driversLicenseState: "IL", driversLicenseIssued: "2015-01-01", driversLicenseExpires: "2031-01-01", maritalStatus: "single",
  currentlyInsured: "yes", vehicleYear: 2018, vehicleMake: "Honda", vehicleModel: "Civic", vehicleVin: "1HGCM82633A004352", vehicleAnnualMiles: 9000, vehicleUse: "commute",
  petName: "Biscuit", petSpecies: "dog", petBreed: "Beagle", petAge: 4, petSex: "female", petNeutered: "yes", petSize: "medium", petConditions: "no",
  homeType: "house", homeYearBuilt: 1990, homeSquareFeet: 1500, heightFeet: 5, heightInches: 8, weightPounds: 160, tobaccoUse: "no", healthConditions: "no",
  savedAnswers: [], siteQuestions: [], siteQuestionsListed: 0,
} satisfies Profile;

/** The details the check judges: every one the editor has a box for. */
const FIELDS = (Object.keys(SAMPLE) as Array<keyof Profile>).filter((key): key is CheckedField => !["savedAnswers", "siteQuestions", "siteQuestionsListed", "sitePasswords"].includes(key));

/** No value saved: an empty box, or a number or choice never set. */
function unset(value: unknown): boolean {
  return value === undefined || value === null || value === "" || (typeof value === "number" && Number.isNaN(value));
}

/** Whether the app's own check turns the sample person down with this one detail in place of theirs. */
function failsAlone(field: CheckedField, value: unknown): boolean {
  try {
    validateProfile({ ...SAMPLE, [field]: value });
    return false;
  } catch {
    return true;
  }
}

/** USPS codes besides the states and DC: the territories, and the armed forces' three. */
const OTHER_USPS = ["PR", "GU", "VI", "AS", "MP", "AA", "AE", "AP"];

/**
 * A saved value the app's own check lets through, but in a shape sites turn down: what the detail
 * is for can't be had with it. Each is a US rule the sites of the list, all US ones, apply.
 */
const UNUSABLE: Partial<Record<CheckedField, (profile: Profile, today: Date) => boolean>> = {
  // A US number's area code and exchange each start 2 to 9, and no area code is N11.
  phone: (p) => !/^[2-9](?!11)\d{2}[2-9]\d{6}$/.test(p.phone),
  // The lowest ZIP code is 00501 and the highest 99950.
  zip: (p) => p.zip < "00501" || p.zip > "99950",
  state: (p) => stateName(p.state) === p.state && !OTHER_USPS.includes(p.state),
  // No number is issued with area 000, 666 or 900 to 999, group 00 or serial 0000.
  ssn: (p) => p.ssn !== "" && /^(000|666|9\d\d)|^\d{3}00|0000$/.test(p.ssn),
  // Not yet born, or under 18: no credit check or account is open to them.
  dateOfBirth: (p, today) => p.dateOfBirth !== "" && ageOn(p.dateOfBirth, today) < 18,
};

/**
 * What every site of a kind asks, for certain: a prequalification's soft pull and a credit
 * application run on the SSN and date of birth (simpleSignups.ts needsSsn), with the phone and
 * address a credit file is found by; a quote is priced by ZIP code. A sign-up asks for less, and
 * what it asks differs by site, so nothing is certain of one but its account password (below).
 */
const KIND_ASKS: Record<SiteInfo["kind"], readonly CheckedField[]> = {
  prequal: ["ssn", "dateOfBirth", "phone", "state", "zip"],
  hardpull: ["ssn", "dateOfBirth", "phone", "state", "zip"],
  signup: [],
  quote: ["zip"],
};

/** The details a credit check can't go without, so one unset there stops the site. */
const CREDIT_NEEDS: readonly CheckedField[] = ["ssn", "dateOfBirth"];

/** A password of each other kind's shape (validateProfile's rules for them), to see whether a site's stated rule would take one. */
const PASSWORD_SHAPES: Record<Exclude<(typeof PASSWORD_VARIANTS)[number], "main">, readonly string[]> = {
  "no-special": ["Abcdef12", "Abcdefgh12345678"],
  long: ["Abcdefgh12345678", "Abcdefgh1234567!"],
  "long-special": ["Abcdefgh1234567!"],
};

/** The rule a site's run found none of the saved passwords to fit, as its hand-off states it (stepFiller.ts). */
const NO_PASSWORD_FITS = /(?:^|[.!?] )((?:(?![.!?] ).)+), and none of your saved passwords is one\b/;

/** The fields a hand-off names as needing an answer: "It needs A, B and C filled in." and "Your profile has no answer for: A, B." */
const NEEDS_FILLING = /\bIt needs (.+?) filled in\./;
const NO_ANSWER_FOR = /\bYour profile has no answer for: (.+?)(?:[.?!](?: |$)| Fill it in the panel|$)/;

/** A field's name as a hand-off lists it, without what the site said of it: "Phone (the site says: ...)". */
function named(name: string): string {
  return name.replace(/\s*\((?:the site says|your saved answer|the site doesn't list)[^)]*\)?\s*$/, "").trim();
}

/** The names in a hand-off's list, each alone and the list whole: a name may hold a comma or an "and" of its own. */
function namesIn(reason: string): string[] {
  const lists = [NEEDS_FILLING.exec(reason)?.[1], NO_ANSWER_FOR.exec(reason)?.[1]].filter((list): list is string => !!list);
  return [...new Set(lists.flatMap((list) => [list, ...list.split(/, | and /)]).map(named).filter(Boolean))];
}

const CONTROLS: readonly Control[] = ["text", "select", "radio", "checkbox"];

/** The filler's question a field name asks, as it would read a box so labelled, with the kind of box it is one of. */
function questionOf(name: string): { question: Question; field: FieldInfo } | null {
  for (const control of CONTROLS) {
    const field: FieldInfo = { control, inputType: "text", label: name, question: name, haystack: name.toLowerCase() };
    const question = classify(field);
    if (question) return { question, field };
  }
  return null;
}

/**
 * The unset details a question the profile can't answer is answered from, or none where the
 * profile answers it, or where no detail of it would: found by answering it as the sample person
 * wherever the profile has nothing, then taking each of those away again.
 */
function answeredFrom(question: Question, field: FieldInfo, profile: Profile): CheckedField[] {
  const answers = (p: Profile): boolean => {
    try {
      return question.answer(p, field) !== null;
    } catch {
      return false;
    }
  };
  // The SSN and date of birth: a question on them may still give an answer without one (missingFor says).
  const lacks = missingFor(question.id, profile);
  if (lacks) return [lacks];
  if (answers(profile)) return [];
  const open = FIELDS.filter((key) => unset(profile[key]) && !unset(SAMPLE[key]));
  const filled = { ...profile, ...Object.fromEntries(open.map((key) => [key, SAMPLE[key]])) } as Profile;
  if (!answers(filled)) return [];
  const needed = open.filter((key) => !answers({ ...filled, [key]: profile[key] }));
  // Any one of several would do: the first that does.
  return needed.length ? needed : open.filter((key) => answers({ ...profile, [key]: SAMPLE[key] })).slice(0, 1);
}

/**
 * The details a site's last run stopped for, by its reason, that the profile still has nothing
 * for. `profile` is as the run fills with it: its account password the first saved one the site
 * would be typed (passwordsOf), whichever of them that is.
 */
function fromReason(reason: string, profile: Profile): CheckedField[] {
  const fields = new Set<CheckedField>();
  for (const name of namesIn(reason)) {
    const asked = questionOf(name);
    if (asked) for (const field of answeredFrom(asked.question, asked.field, profile)) fields.add(field);
  }
  // "This site needs your SSN and date of birth; add them in your profile".
  const lacking = /\bThis site needs your (.+?); add (?:it|them) in your profile/.exec(reason)?.[1] ?? "";
  if (/\bSSN\b/.test(lacking) && !profile.ssn) fields.add("ssn");
  if (/\bdate of birth\b/.test(lacking) && !profile.dateOfBirth) fields.add("dateOfBirth");
  // A password rule none of the saved ones fits: the first kind not saved yet whose shape the rule would take.
  const stated = NO_PASSWORD_FITS.exec(reason)?.[1];
  const rule = stated ? ruleFromMessage(stated) : null;
  if (rule) {
    const kind = PASSWORD_VARIANTS.find((variant) => variant !== "main" && !profile[PASSWORD_FIELDS[variant]] && PASSWORD_SHAPES[variant].some(rule));
    if (kind) fields.add(PASSWORD_FIELDS[kind]);
  }
  return [...fields];
}

/** The profile as saved, every detail present: one saved before a detail existed has it unset. */
function withEveryField(stored: Partial<Profile>): Profile {
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const blank = Object.fromEntries(FIELDS.map((key) => [key, typeof SAMPLE[key] === "number" ? null : ""]));
  const given = Object.fromEntries(Object.entries(stored).filter(([, value]) => value !== undefined));
  const sitePasswords = stored.sitePasswords && typeof stored.sitePasswords === "object" ? stored.sitePasswords : {};
  return {
    ...blank, ...given, sitePasswords,
    ...Object.fromEntries(PASSWORD_VARIANTS.map((variant) => [PASSWORD_FIELDS[variant], typeof stored[PASSWORD_FIELDS[variant]] === "string" ? stored[PASSWORD_FIELDS[variant]] : ""])),
    // As the app's own check reads them (validateProfile), so a shape is judged on what a run would type.
    phone: text(stored.phone).replace(/\D/g, ""), zip: text(stored.zip).trim(), state: text(stored.state).trim().toUpperCase(),
    ssn: text(stored.ssn).trim(), dateOfBirth: text(stored.dateOfBirth).trim(),
    savedAnswers: Array.isArray(stored.savedAnswers) ? stored.savedAnswers : [],
    siteQuestions: Array.isArray(stored.siteQuestions) ? stored.siteQuestions.filter((q): q is SiteQuestionEntry => !!q && typeof q.site === "string" && typeof q.question === "string") : [],
    siteQuestionsListed: stored.siteQuestionsListed ?? 0,
  } as Profile;
}

/**
 * The check of a saved profile (`stored`, as read, not yet validated) for a run of `sites`, with
 * the profile's own last outcomes on them (`records`, its ledger's): the details to fix, the one
 * most sites need first, and how many of the sites would stop for any of them.
 */
export function checkProfile(stored: Partial<Profile>, sites: readonly CheckedSite[], records: Readonly<Record<string, SiteRecord>>, today: Date): ProfileCheck {
  const profile = withEveryField(stored);
  /** Each detail to fix, with the sites that need it. */
  const found = new Map<string, { item: Omit<ProfileCheckItem, "sites">; sites: Set<string> }>();
  const add = (key: string, item: Omit<ProfileCheckItem, "sites">, site: string) => {
    const entry = found.get(key) ?? { item, sites: new Set<string>() };
    entry.sites.add(site);
    found.set(key, entry);
  };
  const field = (name: CheckedField, problem: ProfileCheckItem["problem"], site: string) => add(`field ${name}`, { target: { kind: "field", field: name }, problem }, site);

  // 1. What the app's own check turns down: no run starts with it, so every site needs it.
  const refused = FIELDS.filter((name) => failsAlone(name, stored[name]));
  // 2. What it lets through that sites turn down, by the kind of site that asks for it.
  const unusable = FIELDS.filter((name) => !refused.includes(name) && !unset(profile[name]) && UNUSABLE[name]?.(profile, today));
  // 3. The site questions a run asked (not one only listed ahead of time, which a run may never ask), still unanswered.
  const questions = profile.siteQuestions.filter((q) => !q.answer?.trim() && (q.at || q.rejected));
  /** What a reason leaves to fix, by the reason: many sites of a platform stop with the same words. */
  const read = new Map<string, CheckedField[]>();

  for (const site of sites) {
    for (const name of refused) field(name, unset(stored[name]) ? "empty" : "unusable", site.id);
    for (const name of unusable) if (KIND_ASKS[site.kind].includes(name)) field(name, "unusable", site.id);
    for (const name of CREDIT_NEEDS) if (KIND_ASKS[site.kind].includes(name) && unset(profile[name])) field(name, "empty", site.id);
    // A sign-up's password boxes go to the user with no password saved for it.
    const password = passwordsOf(profile, site.id)[0]?.password ?? "";
    if (site.kind === "signup" && !password) field("accountPassword", "empty", site.id);
    for (const q of questions) {
      if (q.site === site.id) add(`question ${siteQuestionKey(q)}`, { target: { kind: "question", site: q.site, siteName: q.siteName || q.site, question: q.question }, problem: "empty" }, site.id);
    }
    // 4. What its last run stopped for, where the profile still has nothing for it.
    const record = records[site.id];
    if (record && needsYou(record) === "question" && typeof record.reason === "string") {
      const key = `${password ? "with" : "without"} ${record.reason}`;
      const left = read.get(key) ?? fromReason(record.reason, { ...profile, accountPassword: password });
      read.set(key, left);
      for (const name of left) field(name, "empty", site.id);
    }
  }

  const items = [...found.values()].map(({ item, sites: needing }) => ({ ...item, sites: needing.size }));
  // The detail most sites need first; a profile's own details before site questions.
  items.sort((a, b) => b.sites - a.sites || Number(a.target.kind === "question") - Number(b.target.kind === "question"));
  return { items, sites: new Set([...found.values()].flatMap((entry) => [...entry.sites])).size };
}
