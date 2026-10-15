import {
  answerKey,
  type BankAccounts, type CardPreference, type Education, type EmploymentLength, type EmploymentStatus, type HousingStatus, type Language,
  type Gender, type HomeType, type LoanPurpose, type MaritalStatus, type NamePrefix, type NameSuffix, type PetSize, type PhoneType, type Profile, type Vehicle, type VehicleUse, type YesNo,
} from "../../shared/types";

export type Control = "text" | "select" | "radio" | "checkbox";

/** What the filler knows about one form control, as read from the page. */
export interface FieldInfo {
  control: Control;
  /** The input's type attribute, e.g. "date" or "tel". */
  inputType: string;
  /** The control's own label; for a radio or checkbox, the option's text. */
  label: string;
  /** For radios: the group's question (legend, radiogroup label, or surrounding text). */
  question: string;
  /** Label, question, name, id, autocomplete and placeholder, lowercased, for matching. */
  haystack: string;
  /** Whether the site marks it required, where known. */
  required?: boolean;
  /** A text box that offers its own suggestions to pick from (a lookup), where known. */
  combobox?: boolean;
}

/** Decides whether an option's text is the answer: a RegExp, or a custom test. */
export type Matcher = Pick<RegExp, "test">;

export type Answer =
  /**
   * Type this. `pick` ranks suggestions if the field turns out to be a lookup; `also` are other
   * spellings to type into a lookup that offers nothing for `text` (Costa lists "USA").
   */
  | { kind: "text"; text: string; pick?: Matcher[]; also?: string[] }
  /**
   * Choose the select option or radio whose text matches, else the one `otherwise` matches, else
   * the first of `then` that one matches (a breed list: the breed, then a mixed breed of its size).
   */
  | { kind: "choice"; option: Matcher; otherwise?: Matcher; then?: readonly Matcher[] }
  /** Tick this checkbox. */
  | { kind: "check" }
  /** Untick this checkbox. */
  | { kind: "uncheck" }
  /** A known question we deliberately leave as the site has it. */
  | { kind: "leave" };

/**
 * A question the filler recognises: the global QUESTIONS, or a site's own (StepRules.questions),
 * written with the answer helpers below (`text`, `choice`, `check`, `uncheck`, `leave`).
 */
export interface Question {
  /** What the field was recognised as, in page shapes and logs. Site questions use their own ids. */
  id: string;
  /** Phrasings of the question; any one matching the field's haystack is enough. */
  ask: RegExp[];
  controls: Control[];
  /** null means "known question, but no safe answer": a required one is handed to the user. */
  answer(p: Profile, field: FieldInfo): Answer | null;
}

const TEXT: Control[] = ["text"];
const CHOICE: Control[] = ["select", "radio"];
const TEXT_OR_CHOICE: Control[] = ["text", "select", "radio"];
const CHECKBOX: Control[] = ["checkbox"];
const ANY: Control[] = ["text", "select", "radio", "checkbox"];

/**
 * A site's own question (StepRules.questions), checked before the global QUESTIONS, e.g. a box
 * asking for two profile fields at once that no other site asks for that way.
 */
export type SiteQuestion = Question;

/** Type `t`; `pick` and `also` as in Answer, for a lookup. */
export const text = (t: string, pick?: Matcher[], also?: string[]): Answer => ({ kind: "text", text: t, pick, ...(also ? { also } : {}) });
/** Choose the option whose text matches, else, where none does, the one `otherwise` matches, then each of `then` in turn. */
export const choice = (option: Matcher, otherwise?: Matcher, ...then: Matcher[]): Answer => ({ kind: "choice", option, ...(otherwise ? { otherwise } : {}), ...(then.length ? { then } : {}) });
/** Tick the checkbox. */
export const check = (): Answer => ({ kind: "check" });
/** Untick the checkbox. */
export const uncheck = (): Answer => ({ kind: "uncheck" });
/** Leave the field as the site has it. */
export const leave = (): Answer => ({ kind: "leave" });
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const YES = /^(yes|y|s[ií])\b/i;
const NO = /^(no|n)\b/i;
const yesNo = (v: YesNo): Answer => choice(v === "yes" ? YES : NO);

const HOUSING: Record<HousingStatus, RegExp> = {
  rent: /\brent/i,
  own: /\bown|mortgage|homeowner/i,
  // Mission Lane: "Rent", "Own" or "Neither".
  other: /other|live with|family|rent.?free|^neither$/i,
};

/**
 * Options may be plain ("Employed") or first person (Carvana: "I'm employed (full or part
 * time)", "I'm employed but economic conditions are reducing my hours/pay"). "Employed"
 * never picks a reduced-hours option, which is a different answer.
 */
const EMPLOYMENT: Record<EmploymentStatus, RegExp> = {
  employed: /^(i['’]?m |i am )?(employed|full.?time|part.?time|employed by)(?!.*\b(reduc|furlough|but)\b)/i,
  // Sites without a self-employed option (Carvana) count it as employed.
  "self-employed": /self.?employed|business owner|own (my|a) business|^(i['’]?m |i am )employed \(full or part/i,
  unemployed: /unemployed|furlough|not (currently )?employed|not working/i,
  // U.S. Bank's income sources say "Pension/retirement income".
  retired: /retire(d|ment)|primary income is fixed|fixed income/i,
  student: /student/i,
  other: /^other/i,
};

const BANK: Record<BankAccounts, RegExp> = {
  "checking-and-savings": /check\w*\s*(and|&|\+|\/)\s*sav|sav\w*\s*(and|&|\+|\/)\s*check|^both/i,
  checking: /^checking( account)?( only)?$|^checking only/i,
  savings: /^savings?( account)?( only)?$|^savings? only/i,
  none: /^none|^neither|^no\b|don.?t have|do not have/i,
};

const EDUCATION: Record<Exclude<Education, "">, RegExp> = {
  "less-than-high-school": /less than (a )?high school|some high school|no (high school )?diploma/i,
  "high-school": /^(high school|ged)/i,
  "some-college": /some college|associate/i,
  bachelors: /bachelor/i,
  graduate: /advanced|\bgraduate|master|doctor|ph\.?d|professional degree/i,
};

/** A representative number of years for each profile answer, matched against each site's ranges. */
const EMPLOYMENT_YEARS: Record<Exclude<EmploymentLength, "">, number> = { "under-1": 0.5, "1-2": 1.5, "2-5": 3.5, "5-plus": 7 };

/**
 * Reads a tenure option such as "Less than 1 year", "1-2 years", "2 to 5 years",
 * "6 months - 1 year" or "5+ years" as a [min, max) range in years.
 */
export function tenureRange(option: string): [number, number] | null {
  const t = option.toLowerCase().replace(/[–—]/g, "-");
  const n = String.raw`(\d+(?:\.\d+)?)\s*(years?|yrs?|months?|mos?)?`;
  const years = (value: string, unit = "") => (/^mo/.test(unit) ? Number(value) / 12 : Number(value));
  let m = t.match(new RegExp(String.raw`(less than|under|fewer than|<)\s*${n}`));
  if (m) return [0, years(m[2]!, m[3] ?? "year")];
  m = t.match(new RegExp(String.raw`${n}\s*(\+|or more|and (over|up|more)|plus)|(more than|over|at least)\s*${n}`));
  if (m) return m[1] ? [years(m[1], m[2] ?? "year"), Infinity] : [years(m[6]!, m[7] ?? "year"), Infinity];
  m = t.match(new RegExp(String.raw`${n}\s*(-|to)\s*${n}`));
  if (m) {
    const unit = m[5] ?? m[2] ?? "year";
    return [years(m[1]!, m[2] ?? unit), years(m[4]!, unit)];
  }
  return null;
}

const PHONE_TYPE: Record<Exclude<PhoneType, "">, RegExp> = {
  mobile: /cell|mobile|wireless/i,
  home: /home|landline|residen/i,
  work: /work|business|office/i,
};

const LANGUAGE: Record<Language, RegExp> = {
  english: /english|ingl[eé]s/i,
  spanish: /spanish|espa[ñn]ol/i,
};

/** Street suffixes and directions as sites and Google may spell them. */
const STREET_WORDS: string[][] = [
  ["st", "street"], ["ave", "av", "avenue"], ["rd", "road"], ["dr", "drive"], ["blvd", "boulevard"], ["ln", "lane"],
  ["ct", "court"], ["cir", "circle"], ["pl", "place"], ["pkwy", "parkway"], ["hwy", "highway"], ["ter", "terrace"],
  ["trl", "trail"], ["sq", "square"], ["n", "north"], ["s", "south"], ["e", "east"], ["w", "west"],
  ["ne", "northeast"], ["nw", "northwest"], ["se", "southeast"], ["sw", "southwest"],
];

/** A breed's "mix" wording: "Labrador Retriever mix", "Labrador Retriever (Mixed)", "Poodle cross". */
const MIX = /\s*\(?\b(mix|mixed|mixed breed|cross)\)?\s*$/i;
const withoutMix = (breed: string) => ` ${breed}`.replace(MIX, "").trim();

/** A typical weight in pounds for a pet of each size, to find a list's mixed breed for it. */
const SIZE_POUNDS: Record<Exclude<PetSize, "">, number> = { small: 15, medium: 40, large: 70 };

/**
 * Whether an option is a mixed breed of the pet's size, by the weights it gives ("Mixed Breed (20 -
 * 55 lbs)", "Mixed Breed (Less than 10 lbs)", "Mixed Breed (90 lbs +)") or by a size word ("Mixed
 * Breed - Medium"). An option giving neither says nothing about size: false.
 */
function mixedOfSize(option: string, size: Exclude<PetSize, "">): boolean {
  if (!/\bmix(ed)?\b/i.test(option)) return false;
  const pounds = SIZE_POUNDS[size];
  const range = /(\d+)\s*(?:-|–|to)\s*(\d+)\s*(lbs?|pounds)?/i.exec(option);
  if (range) return pounds >= Number(range[1]) && pounds <= Number(range[2]);
  const under = /\b(less than|under|up to)\s*(\d+)\s*(lbs?|pounds)/i.exec(option);
  if (under) return pounds < Number(under[2]);
  const over = /(\d+)\s*(lbs?|pounds)?\s*(\+|or more|and (up|over))|\b(over|more than)\s*(\d+)/i.exec(option);
  if (over) return pounds >= Number(over[1] ?? over[6]);
  const word = /\b(toy|mini|small)\b/i.test(option) ? "small" : /\bmedium\b/i.test(option) ? "medium" : /\b(large|giant|x-?large)\b/i.test(option) ? "large" : null;
  return word === size;
}

/**
 * Ranks a breed list's options, or a breed lookup's suggestions, for the profile's breed: the
 * profile's own wording, then the breed without its "mix", then the same breed in more words
 * ("Labrador Retriever (Yellow)"; a mix of it only for a mix). For a mix, then a mix named by the
 * breed's first word ("Labrador Mix"), a mixed breed of the pet's size, and a mixed breed giving no
 * size. Last, a "not listed" or "other breed" option. Never a mixed breed for a purebred.
 */
export function breedRanking(breed: string, size: PetSize): Matcher[] {
  const isMix = MIX.test(` ${breed}`);
  const base = escape(withoutMix(breed)).replace(/\s+/g, "[\\s-]+");
  const mixWord = /\b(mix|mixed|cross)\b/i;
  const ranks: Matcher[] = [];
  // A breed that is only "Mixed" names no breed of its own.
  if (base) {
    if (isMix) ranks.push(new RegExp(`^${base}\\W*(mix|mixed|cross)(\\s*breed)?\\W*$`, "i"));
    ranks.push(new RegExp(`^${base}$`, "i"));
    ranks.push({ test: (o) => new RegExp(`^${base}\\b`, "i").test(o) && (isMix || !mixWord.test(o)) });
    if (isMix) ranks.push(new RegExp(`^${escape(withoutMix(breed).split(/\s+/)[0]!)}\\b.*\\b(mix|mixed|cross)\\b`, "i"));
  }
  if (isMix || !base) {
    if (size) ranks.push({ test: (o) => mixedOfSize(o.trim(), size) });
    ranks.push({ test: (o) => /^(mixed( breed)?|mix|mutt|mixed\/other)\b/i.test(o.trim()) && !/\d|\b(toy|mini|small|medium|large|giant)\b/i.test(o) });
  }
  ranks.push(/^(other|other breed|breed not listed|not listed|my breed is not listed|unknown|i don'?t know)\b/i);
  return ranks;
}

/**
 * A lookup's suggestion test (Answer `pick`) that can say, in words holding none of the profile's
 * values, why a suggestion failed it (`explain`), or that it counts only where the page already
 * shows the profile's ZIP in another box (`onlyWithZip`): a street-only list a ZIP asked for before
 * scopes.
 */
export interface LookupMatcher extends Matcher {
  explain?(suggestion: string): string;
  onlyWithZip?: boolean;
}

/** A unit after the street, as lookups write it their own way or leave it out: "Apt 2", "#2", "Suite 300". */
const UNIT = String.raw`(?:(?:apt|apartment|unit|ste|suite|bldg|building|fl|floor|rm|room)\.?\s*#?|#)\s*[\w-]+`;

/**
 * Ranks address suggestions: first the exact street in our city, then the street with extra words
 * (e.g. a direction Google adds) in our city, each naming our state or ZIP before naming none; a
 * unit between the street and the city doesn't count against it. Then the street with our ZIP in
 * another town's name (the post office's name for the town and the lookup's can differ). Last,
 * where the page shows our ZIP already, the street alone. Never a city-only match, which could be a
 * different street.
 */
function addressSuggestionRanking(street: string, city: string, state: string, zip: string): LookupMatcher[] {
  const bare = street.replace(new RegExp(`(?:,\\s*|\\s+)${UNIT}$`, "i"), "");
  const words = bare.toLowerCase().replace(/[.,#]/g, " ").split(/\s+/).filter(Boolean);
  const pattern = words
    .map((w) => {
      const spellings = STREET_WORDS.find((group) => group.includes(w));
      return spellings ? `(?:${spellings.join("|")})\\.?` : escape(w);
    })
    .join("\\s+");
  // Spacing in city names varies by site ("McLean" vs "Mc Lean").
  const town = [...city.replace(/\s+/g, "")].map(escape).join("\\s*");
  const right = new RegExp(`^${pattern}(?:[\\s,]+${UNIT})?[\\s,]+${town}\\b`, "i");
  const anywhere = new RegExp(`^${pattern}\\b.*?\\b${town}\\b`, "i");
  const streetFirst = new RegExp(`^${pattern}\\b`, "i");
  const ourName = new RegExp(`\\b${escape(stateName(state))}\\b`, "gi");
  /**
   * What a suggestion says after `upTo` (its street and city), when it starts so. Lookups list the
   * same street and town name in other states (Wells Fargo's), so a state or ZIP there that isn't
   * ours rules it out. Codes count only in capitals: "Ct" can be a court.
   */
  const said = (s: string, upTo: RegExp): { ours: boolean; other: boolean; zip: boolean } | null => {
    const m = upTo.exec(s);
    if (!m) return null;
    const rest = s.slice(m.index + m[0].length);
    const codes: string[] = (rest.match(/\b[A-Z]{2}\b/g) ?? []).filter((c) => c in STATE_NAMES);
    const zips: string[] = rest.match(/\b\d{5}\b/g) ?? [];
    const withoutOurs = rest.replace(ourName, " ");
    const otherName = Object.entries(STATE_NAMES).some(([code, name]) => code !== state && new RegExp(`\\b${escape(name)}\\b`, "i").test(withoutOurs));
    return {
      ours: codes.includes(state) || zips.includes(zip) || withoutOurs !== rest,
      other: codes.some((c) => c !== state) || zips.some((z) => z !== zip) || otherName,
      zip: zips.includes(zip),
    };
  };
  const after = (s: string) => said(s, right) ?? said(s, anywhere);
  const ranked = (re: RegExp, needOurs: boolean): LookupMatcher => ({
    test: (s) => {
      const what = re.test(s) ? after(s) : null;
      return !!what && !what.other && (what.ours || !needOurs);
    },
  });
  const anotherTown: LookupMatcher = {
    test: (s) => {
      const what = said(s, streetFirst);
      return !!what && what.zip && !what.other;
    },
  };
  // Nothing after the street but perhaps its unit: no town, state or ZIP to tell it by.
  const streetAlone = new RegExp(`^${pattern}(?:[\\s,]+${UNIT})?[\\s,.]*$`, "i");
  const alone: LookupMatcher = { test: (s) => streetAlone.test(s.trim()), onlyWithZip: true };
  const best = ranked(right, true);
  best.explain = (s) => {
    if (!streetFirst.test(s)) return "another street";
    const inTown = after(s);
    if (inTown) return inTown.other ? "your street and town in another state or ZIP" : "your street and town";
    if (streetAlone.test(s.trim())) return "your street with no town";
    const what = said(s, streetFirst)!;
    return what.other ? "your street in another town, state or ZIP" : "your street in another town";
  };
  return [best, ranked(anywhere, true), ranked(right, false), ranked(anywhere, false), anotherTown, alone];
}

/** The street, typed alone: the site's lookup supplies city, state and ZIP (addressSuggestionRanking). */
function streetAnswer(p: Profile): Answer {
  const street = p.addressLine1.split(",")[0]!.trim();
  return text(street, addressSuggestionRanking(street, p.city, p.state, p.zip));
}

/** The United States as a country list names it. Not "US Minor Outlying Islands" or "U.S. Virgin Islands". */
// MGM's list reads "United States of America (the)".
const US_COUNTRY = /^(the )?(united states( of america)?|usa?|u\.s\.(a\.)?)( \((us|usa|the)\))?( \+1)?$/i;

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Whole years from an ISO date of birth to `today`. */
export function ageOn(iso: string, today: Date): number {
  const [year, month, day] = iso.split("-").map(Number) as [number, number, number];
  const birthdayPassed = today.getMonth() + 1 > month || (today.getMonth() + 1 === month && today.getDate() >= day);
  return today.getFullYear() - year - (birthdayPassed ? 0 : 1);
}

/** The profile's optional fields a site may still need, as a reason names them. */
export type OptionalField = "ssn" | "dateOfBirth";

const OPTIONAL_NAMES: Record<OptionalField, string> = { ssn: "SSN", dateOfBirth: "date of birth" };

/** The questions answered from each optional field, by id, the site files' own included. */
const ANSWERED_FROM: Record<OptionalField, ReadonlySet<string>> = {
  ssn: new Set(["ssn", "ssnLast4"]),
  dateOfBirth: new Set(["dateOfBirth", "birthMonth", "birthDay", "birthYear", "birthMonthDay", "birthMonthYear", "age", "ageAffirmation"]),
};

/** The optional field the profile leaves empty that `question` is answered from, or null. */
export function missingFor(question: string | null, profile: Pick<Profile, OptionalField>): OptionalField | null {
  if (!question) return null;
  return (Object.keys(ANSWERED_FROM) as OptionalField[]).find((field) => !profile[field] && ANSWERED_FROM[field].has(question)) ?? null;
}

/** "This site needs your SSN and date of birth; add them in your profile": the reason a site stops for. */
export function missingReason(fields: readonly OptionalField[]): string {
  const names = [...new Set(fields)].map((f) => OPTIONAL_NAMES[f]);
  return `This site needs your ${names.join(" and ")}; add ${names.length > 1 ? "them" : "it"} in your profile`;
}

/** The hand-off for a site that needs them: added in the profile, or typed in the panel; `also`, what else the page needs. */
export function missingHandOff(fields: readonly OptionalField[], also = ""): string {
  const them = new Set(fields).size > 1 ? "them" : "it";
  return `${missingReason(fields)}, or type ${them} in the panel.${also ? ` ${also}` : ""} Then click Continue in the sidebar.`;
}

function formatDob(iso: string): string {
  const [year, month, day] = iso.split("-");
  return `${month}/${day}/${year}`;
}

const MARITAL: Record<Exclude<MaritalStatus, "">, RegExp> = {
  single: /^(single|never married)/i,
  married: /^married/i,
  divorced: /^divorced/i,
  widowed: /^widow/i,
  "domestic-partner": /domestic partner|civil union/i,
};
const VEHICLE_USE: Record<Exclude<VehicleUse, "">, RegExp> = {
  commute: /commut|work|school/i,
  pleasure: /pleasure|personal/i,
  business: /business/i,
};
const HOME_TYPE: Record<Exclude<HomeType, "">, RegExp> = {
  house: /^(single.?family|house|home)/i,
  townhouse: /town ?(house|home)|row ?house/i,
  condo: /condo/i,
  apartment: /apartment/i,
  mobile: /mobile|manufactured/i,
};

const GENDER: Record<Exclude<Gender, "">, RegExp> = {
  female: /^(f|female|woman|women('s)?)\b/i,
  male: /^(m|male|man|men('s)?)\b/i,
  "non-binary": /non.?binary|another gender|other/i,
  "prefer-not": /prefer not|rather not|decline|not (to )?say/i,
};

const NAME_PREFIX: Record<Exclude<NamePrefix, "">, RegExp> = {
  mr: /^mr\.?$/i, ms: /^ms\.?$/i, mrs: /^mrs\.?$/i, miss: /^miss$/i, mx: /^mx\.?$/i, dr: /^dr\.?$|^doctor$/i,
  none: /^no(ne| title)|^n\/a$/i,
};

/** As typed into a suffix box. */
const NAME_SUFFIX_TEXT: Record<Exclude<NameSuffix, "">, string> = { jr: "Jr", sr: "Sr", ii: "II", iii: "III", iv: "IV", v: "V" };

/** A site's own spelling of each: "JR", "Jr", "Jr.", "Junior"; "II", "2nd". "III" is not "II". */
const NAME_SUFFIX: Record<Exclude<NameSuffix, "">, RegExp> = {
  jr: /^(jr\b|junior\b)/i,
  sr: /^(sr\b|senior\b)/i,
  ii: /^(ii|2nd|second)\b/i,
  iii: /^(iii|3rd|third)\b/i,
  iv: /^(iv|4th|fourth)\b/i,
  v: /^(v|5th|fifth)\b/i,
};

const CARD_PREFERENCE: Record<Exclude<CardPreference, "">, RegExp> = {
  "cash-back": /cash ?back/i,
  travel: /^travel|travel rewards/i,
  airline: /airline|miles/i,
  cruise: /cruise/i,
  "low-interest": /low(er)? (interest|intro|apr|rate)|interest rate/i,
  student: /student/i,
  "building-credit": /build(ing)? credit|secured/i,
  "no-preference": /no preference|not sure|any/i,
};

const LOAN_PURPOSE_TEXT: Record<Exclude<LoanPurpose, "">, string> = {
  "debt-consolidation": "Debt consolidation", "credit-card-refinancing": "Credit card refinancing", "home-improvement": "Home improvement",
  "major-purchase": "Major purchase", car: "Car", medical: "Medical", business: "Business", moving: "Moving", vacation: "Vacation",
  wedding: "Wedding", other: "Other",
};

const LOAN_PURPOSE: Record<Exclude<LoanPurpose, "">, RegExp> = {
  "debt-consolidation": /debt|consolidat/i,
  "credit-card-refinancing": /credit card|refinanc/i,
  "home-improvement": /home (improvement|repair|renovation)/i,
  "major-purchase": /(major|large|big) purchase/i,
  car: /\b(car|auto|vehicle)\b/i,
  medical: /medical|health/i,
  business: /business/i,
  moving: /moving|relocat/i,
  vacation: /vacation|travel/i,
  wedding: /wedding/i,
  other: /^other/i,
};

const VEHICLE: Record<Exclude<Vehicle, "">, RegExp> = {
  "paid-off": /paid (it )?(in full|off)|own (it )?outright/i,
  loan: /(auto|car) loan|financ/i,
  leasing: /leas/i,
  none: /^no\b|don'?t have|do not have/i,
};

/** Ordered most-specific first: the first question whose phrasing matches wins. */
export const QUESTIONS: Question[] = [
  // Agreeing to be called or texted is the user's own choice, never ticked for them. First, so
  // a consent that also mentions email or electronic delivery isn't taken for paperless.
  {
    id: "contactConsent",
    ask: [/consent to be contacted/, /(agree|consent) to (be contacted|receive (calls|texts|text messages))/],
    controls: CHECKBOX,
    answer: (p) => (p.contactConsent === "yes" ? { kind: "check" } : p.contactConsent === "no" ? { kind: "leave" } : null),
  },
  // Insurance quotes (Profile's Driver, Vehicle, Pet, Home and Health fields), before the name,
  // date, state and gender questions their wording would otherwise meet: "License state" is the
  // license's, not the address's; "Pet's name" a pet's, not the user's. Unset, a required one
  // goes to the user.
  {
    id: "driversLicenseNumber",
    ask: [/\b(driver'?s? )?licen[cs]e (number|no\.?|#)/, /\bdl (number|no\.?|#)/, /\bdriverslicense(number)?\b/],
    controls: TEXT,
    answer: (p) => (p.driversLicenseNumber ? text(p.driversLicenseNumber) : null),
  },
  {
    id: "driversLicenseState",
    ask: [/\blicen[cs]e (issuing )?state\b/, /\bstate (of|that issued (your|the)) (driver'?s? )?licen[cs]e\b/, /\b(licen[cs]e|dl) (issued )?state\b/],
    controls: TEXT_OR_CHOICE,
    answer: (p, f) =>
      !p.driversLicenseState ? null : f.control === "text" ? text(p.driversLicenseState) : choice(new RegExp(`^(${p.driversLicenseState}|${escape(stateName(p.driversLicenseState))})$`, "i")),
  },
  {
    id: "driversLicenseIssued",
    ask: [/\blicen[cs]e (issue|issued) date\b/, /\bdate (your |the )?licen[cs]e was issued\b/, /\blicen[cs]e.{0,20}\bissued\b/],
    controls: TEXT,
    answer: (p, f) => (!p.driversLicenseIssued ? null : text(f.inputType === "date" ? p.driversLicenseIssued : formatDob(p.driversLicenseIssued))),
  },
  {
    id: "driversLicenseExpires",
    ask: [/\blicen[cs]e.{0,20}\bexpir/, /\bexpir\w*.{0,20}\blicen[cs]e\b/],
    controls: TEXT,
    answer: (p, f) => (!p.driversLicenseExpires ? null : text(f.inputType === "date" ? p.driversLicenseExpires : formatDob(p.driversLicenseExpires))),
  },
  {
    id: "maritalStatus",
    ask: [/\bmarital status\b/, /\bare you (currently )?married\b/],
    controls: CHOICE,
    answer: (p) => (p.maritalStatus ? choice(MARITAL[p.maritalStatus]) : null),
  },
  {
    id: "currentlyInsured",
    ask: [/\b(currently|now) (have|carry) (auto |car )?insurance\b/, /\bcurrently insured\b/, /\bdo you have (auto|car) insurance\b/],
    controls: CHOICE,
    answer: (p) => (p.currentlyInsured ? yesNo(p.currentlyInsured) : null),
  },
  {
    id: "vehicleYear",
    ask: [/\b(vehicle|car|auto) year\b/, /\byear of (your |the )?(vehicle|car)\b/, /\bmodel year\b/, /\bvehicleyear\b/],
    controls: TEXT_OR_CHOICE,
    answer: (p, f) => (p.vehicleYear === null ? null : f.control === "text" ? text(String(p.vehicleYear)) : choice(new RegExp(`^${p.vehicleYear}$`))),
  },
  {
    id: "vehicleMake",
    ask: [/\b(vehicle|car|auto) make\b/, /^\s*make\s*\*?\s*$/, /\bvehiclemake\b/],
    controls: TEXT_OR_CHOICE,
    answer: (p, f) => (!p.vehicleMake ? null : f.control === "text" ? text(p.vehicleMake) : choice(new RegExp(`^${escape(p.vehicleMake)}$`, "i"))),
  },
  {
    id: "vehicleModel",
    ask: [/\b(vehicle|car|auto) model\b/, /^\s*model\s*\*?\s*$/, /\bvehiclemodel\b/],
    controls: TEXT_OR_CHOICE,
    answer: (p, f) => (!p.vehicleModel ? null : f.control === "text" ? text(p.vehicleModel) : choice(new RegExp(`^${escape(p.vehicleModel)}\\b`, "i"))),
  },
  {
    id: "vehicleVin",
    ask: [/\bvin\b/, /vehicle identification number/],
    controls: TEXT,
    answer: (p) => (p.vehicleVin ? text(p.vehicleVin) : null),
  },
  {
    id: "vehicleAnnualMiles",
    ask: [/\bannual (mileage|miles)\b/, /\bmiles (driven )?(per|a|each) year\b/, /\bhow many miles\b/],
    controls: TEXT_OR_CHOICE,
    answer: (p) => (p.vehicleAnnualMiles === null ? null : text(String(p.vehicleAnnualMiles))),
  },
  {
    id: "vehicleUse",
    ask: [/\b(primary|main) use\b/, /\bhow (is|do you use) (the|this|your) (vehicle|car)\b/, /\bvehicle (is )?(primarily |mostly )?used for\b/],
    controls: CHOICE,
    answer: (p) => (p.vehicleUse ? choice(VEHICLE_USE[p.vehicleUse]) : null),
  },
  {
    id: "petName",
    ask: [/\bpet'?s name\b/, /\bname of (your )?pet\b/, /\byour pet'?s name\b/, /\bpetname\b/],
    controls: TEXT,
    answer: (p) => (p.petName ? text(p.petName) : null),
  },
  // Whether there is a pet at home, as a yes or no (Liberty Mutual's "We're curious, do you have a
  // cat or dog at home?"): yes where the profile has one. Before "petSpecies", whose wording it meets.
  {
    id: "hasPet",
    ask: [/\bdo you (have|own) (a |any )?(cats?|dogs?|pets?)( or (a )?(cats?|dogs?))?\b/, /\bany pets\b/],
    controls: CHOICE,
    answer: (p) => (p.petSpecies ? yesNo("yes") : null),
  },
  {
    id: "petSpecies",
    ask: [/\bdog or (a )?cat\b/, /\bcat or (a )?dog\b/, /\b(pet )?species\b/, /\bpet.?species\b/, /\bwhat kind of pet\b/, /\bpet'?s? type\b/, /\bmy pet is a\b/, /pettype\b/, /\btype of pet\b/],
    controls: CHOICE,
    answer: (p) => (p.petSpecies ? choice(p.petSpecies === "dog" ? /^dog/i : /^cat/i) : null),
  },
  {
    id: "petBreed",
    ask: [/\bbreed\b/],
    controls: TEXT_OR_CHOICE,
    // A plain box takes the profile's wording; a list or a lookup the option that fits it best
    // (breedRanking). A lookup is asked for the breed itself, which lists name more often than a
    // mix of it, then for the profile's wording, then for its mixed breeds.
    answer: (p, f) => {
      if (!p.petBreed) return null;
      const ranked = breedRanking(p.petBreed, p.petSize);
      const base = withoutMix(p.petBreed) || p.petBreed;
      if (f.control !== "text") return choice(ranked[0]!, ranked[1], ...ranked.slice(2));
      if (!f.combobox) return text(p.petBreed);
      return text(base, ranked, base === p.petBreed ? [] : [p.petBreed, "Mixed"]);
    },
  },
  {
    id: "petAge",
    ask: [/\bpet'?s? age\b/, /\bhow old is (your pet|he|she|it)\b/, /\bage of (your )?pet\b/, /\bpetage\b/],
    controls: TEXT_OR_CHOICE,
    answer: (p, f) => (p.petAge === null ? null : f.control === "text" ? text(String(p.petAge)) : choice(new RegExp(`^${p.petAge}\\b`))),
  },
  {
    id: "petSex",
    // Trupanion names its group only "QuotePetGender", its tiles "Select Boy pet" and "Select Girl
    // pet"; Pets Best its "Gender" "PetData.Sex", under the pet's other questions.
    ask: [/\bpet'?s (sex|gender)\b/, /\bis your pet (a )?(boy|girl|male|female)\b/, /pet\w*[._ -]?(sex|gender)\b/, /\bselect (boy|girl) pet\b/],
    controls: CHOICE,
    answer: (p) => (p.petSex ? choice(p.petSex === "male" ? /^(male|boy)\b/i : /^(female|girl)\b/i) : null),
  },
  {
    id: "petNeutered",
    ask: [/\b(spayed|neutered)\b/, /\bfixed\b.{0,20}\b(pet|dog|cat)\b/],
    controls: CHOICE,
    answer: (p) => (p.petNeutered ? yesNo(p.petNeutered) : null),
  },
  {
    id: "petSize",
    ask: [/\bpet'?s size\b/, /\bhow big is (your pet|he|she)\b/, /\b(dog|pet) size\b/],
    controls: CHOICE,
    answer: (p) => (p.petSize ? choice(new RegExp(`^${p.petSize}`, "i")) : null),
  },
  {
    id: "petConditions",
    ask: [/\b(pet|dog|cat)\b.{0,40}\bpre-?existing\b/, /\bpre-?existing\b.{0,40}\b(pet|dog|cat)\b/, /\b(health|medical) (issues|conditions)\b.{0,30}\b(pet|dog|cat)\b/],
    controls: CHOICE,
    answer: (p) => (p.petConditions ? yesNo(p.petConditions) : null),
  },
  {
    id: "homeType",
    ask: [/\b(home|property|dwelling) type\b/, /\btype of (home|property|dwelling)\b/],
    controls: CHOICE,
    answer: (p) => (p.homeType ? choice(HOME_TYPE[p.homeType]) : null),
  },
  {
    id: "homeYearBuilt",
    ask: [/\byear (built|constructed)\b/, /\bwhen was (your |the )?(home|house|property) built\b/],
    controls: TEXT_OR_CHOICE,
    answer: (p) => (p.homeYearBuilt === null ? null : text(String(p.homeYearBuilt))),
  },
  {
    id: "homeSquareFeet",
    ask: [/\bsquare (feet|footage)\b/, /\bsq\.? ?ft\b/],
    controls: TEXT,
    answer: (p) => (p.homeSquareFeet === null ? null : text(String(p.homeSquareFeet))),
  },
  {
    id: "heightFeet",
    ask: [/\bheight\b.{0,15}\b(feet|ft)\b/, /^\s*(feet|ft\.?)\s*$/],
    controls: TEXT_OR_CHOICE,
    answer: (p, f) => (p.heightFeet === null ? null : f.control === "text" ? text(String(p.heightFeet)) : choice(new RegExp(`^${p.heightFeet}\\b`))),
  },
  {
    id: "heightInches",
    ask: [/\bheight\b.{0,15}\b(inches|in)\b/, /^\s*(inches|in\.?)\s*$/],
    controls: TEXT_OR_CHOICE,
    answer: (p, f) => (p.heightInches === null ? null : f.control === "text" ? text(String(p.heightInches)) : choice(new RegExp(`^${p.heightInches}\\b`))),
  },
  {
    id: "weightPounds",
    ask: [/\bweight\b/, /\bhow much do you weigh\b/],
    controls: TEXT,
    answer: (p) => (p.weightPounds === null ? null : text(String(p.weightPounds))),
  },
  {
    id: "healthConditions",
    ask: [/\b(do|have) you (have|had|been diagnosed with) (any )?(medical|health|pre-?existing) conditions?\b/, /\bany (medical|health) conditions?\b/],
    controls: CHOICE,
    answer: (p) => (p.healthConditions ? yesNo(p.healthConditions) : null),
  },
  {
    id: "tobaccoUse",
    ask: [/\btobacco\b/, /\bnicotine\b/, /\bdo you smoke\b/, /\bsmoker\b/],
    controls: CHOICE,
    answer: (p) => (p.tobaccoUse ? yesNo(p.tobaccoUse) : null),
  },
  // Signing up for marketing texts or emails is optional and left as it is, even when its fine
  // print agrees to terms too (Journeys' text alerts box: "... I agree to the Terms of Use"). A
  // sign-up unticks one the site ticks, where nothing says it is required (see planSignUp).
  {
    id: "marketingConsent",
    ask: [/\bmarketing (text |sms )?(messages|texts|e-?mails|calls)\b/, /\b(text|sms) (message )?alerts\b/],
    controls: CHECKBOX,
    answer: () => ({ kind: "leave" }),
  },
  // A required yes/no about marketing emails (Virgin Voyages' "Email Updates"): the choice that
  // shares least.
  {
    id: "marketingChoice",
    ask: [/(e-?mail|newsletter) (updates|offers|news)/, /marketing (e-?mails|communications)/, /special offers.*(e-?mail|newsletter)/],
    controls: CHOICE,
    answer: () => choice(/^no\b|no,? thank|don'?t|do not|not now|opt.?out|unsubscribe/i),
  },
  // Checkboxes the user has asked to always tick when present.
  {
    id: "ssnAuthorization",
    ask: [/social security administration/, /(authori[sz]|consent|permission).*(verif|validat|confirm).*(ssn|social security)/, /(ssn|social security).*(verif|validat).*(authori[sz]|consent)/, /(verif|validat)\w* (my |your )?(ssn|social security)/, /ssn verification/],
    controls: CHECKBOX,
    answer: () => ({ kind: "check" }),
  },
  {
    id: "paperless",
    ask: [/paperless/, /e-?statements?/, /electronic (statements|communications|delivery)/, /(statements|communications) (online|electronically)/, /go green/],
    controls: CHECKBOX,
    answer: () => ({ kind: "check" }),
  },
  {
    id: "mailingAddress",
    // A whole word: Synchrony's id for the home street box is "mailingAddress". Not a mailing
    // list (Puma's "Add me to the PUMA mailing list"), which is marketing.
    ask: [/\bmailing\b(?! list)/, /billing address/, /different address/],
    controls: ANY,
    // Except a street box the site requires that names itself the mailing address (Credit One's
    // "Mailing Address*", its one address box): the home street.
    answer: (p, f) => (f.control === "text" && f.required && /^mailing (street )?address( line)?( 1| one)?\b/.test(f.label.toLowerCase()) ? streetAnswer(p) : { kind: "leave" }),
  },
  // Permission to pull a credit report is the user's own to give, like submitting: left to them.
  {
    id: "creditReportConsent",
    // Wells Fargo: "I authorize Wells Fargo Bank, N.A. to conduct a "soft pull" of my credit report".
    // Regions: "... Regions may obtain certain information from your personal credit report".
    // Truist: "I agree to check for available offers without impacting my credit score."
    ask: [
      /authori[sz]e .{0,40}\b(obtain|pull|get|access|request|review|conduct)\b.{0,30}\b(credit|consumer) (report|file|history)/,
      /consent to .{0,40}\b(credit|consumer) (report|check|inquiry)/,
      /\bmay (obtain|pull|review|access)\b.{0,50}\b(your|my) (personal )?(credit|consumer) (report|file)/,
      /\b(agree|consent) to (check|look|search) for .{0,30}\boffers?\b.{0,40}\bcredit\b/,
      // Continental Finance: "I Authorize Pre-qualification. Checking to see if you pre-qualify ...".
      /^i authori[sz]e pre-?qualification\b/,
    ],
    controls: CHECKBOX,
    answer: (p) => (p.agreeToTerms === "yes" ? { kind: "check" } : null),
  },
  // Attestations only the user can make (Regions' "I am not a current or former foreign
  // political official, or an associate or family member of one"): never ticked for them.
  {
    id: "politicalExposure",
    ask: [/(political|public) (official|figure)/, /politically exposed/],
    controls: ANY,
    // "I am not a ... political official" is ticked for someone who isn't one; a question is answered.
    answer: (p, f) => {
      if (!p.politicallyExposed) return null;
      if (f.control !== "checkbox") return yesNo(p.politicallyExposed);
      const denies = /\b(not|never)\b/.test(f.label.toLowerCase());
      return (p.politicallyExposed === "no") === denies ? { kind: "check" } : { kind: "leave" };
    },
  },
  // Regions' "Confirm Income: $ 85,000.00", next to the income typed from the profile: the
  // user confirms the figure. Before "student" and anything else asking about income.
  {
    id: "incomeConfirmation",
    ask: [/^confirm (your )?(annual |total )?income\b/, /^i confirm (that )?(my |the )?(annual |total )?income\b/],
    controls: CHECKBOX,
    // Ticked when the figure shown is the profile's own income.
    answer: (p, f) => (Number((f.label.match(/[\d,]+(\.\d+)?/)?.[0] ?? "").replace(/,/g, "")) === p.annualIncome ? { kind: "check" } : null),
  },
  // Agreeing to terms is the user's own to give too, but recognising it names it in the hand-off
  // before submit even where the site doesn't mark it required (Chase's "I've read and agree").
  {
    id: "termsAgreement",
    // Bank of America: "I have read and consent to these terms."
    // IKEA: "I have read and understood the Terms & Conditions". Bath & Body Works labels its terms box only "Join My Bath & Body Works Rewards.", but names it "tac".
    // Venetian: "I have read and agreed to the Program Terms."
    ask: [/\b(read|reviewed),? (and|&) (agree|accept|consent)(ed|d)?\b/, /\bi (agree|accept)\b.{0,20}\b(terms|conditions|above|disclosures?)\b/, /\| (tac|terms)( \||$)/, /\b(read|reviewed),? (and|&) understood\b.{0,20}\bterms\b/, /\bread, understand,? and (agree|consent|accept)\b/, /\bconsent for electronic (transactions|records|signatures?)\b/, /\besign (act )?(consent|disclosure)\b/,
      // New Balance: "By checking the box, you are creating an account ... and you agree to the Terms". Not
      // where the box also signs up for emails, texts or offers, which stay the user's choice.
      /^(?!.*\b(e-?mails?|texts?|sms|messages|marketing|promotion(al|s)?|offers|news(letters?)?)\b).*\byou (agree|accept) to (the|our|its|these)\b.{0,60}\b(terms|conditions)\b/,
      // Carnival: "... and accept the Carnival Rewards Loyalty Program Terms and Conditions".
      /\baccept (the )?(\S+ ){0,6}terms (and|&) conditions\b/,
      // Agreeing to a privacy policy, a user agreement or a program's rules is agreeing to terms
      // too ("I accept the Privacy Policy", "I agree to the User Agreement"); a box that also signs
      // up for emails, texts or offers is marketing (found first), and stays the user's choice.
      /^(?!.*\b(e-?mails?|texts?|sms|messages|marketing|promotion(al|s)?|offers|news(letters?)?)\b).*\b(agree|accept|consent)\b.{0,40}\b(privacy (policy|notice|statement)|user agreement|terms of (use|service|sale)|program rules|rules (and|&) regulations)\b/],
    controls: CHECKBOX,
    answer: (p) => (p.agreeToTerms === "yes" ? { kind: "check" } : null),
  },
  // A box affirming an age (Ashley's "I affirm I am 13 years of age or older. CA Residents: I
  // affirm I am 18 years of age or older."): ticked when the profile's date of birth makes the
  // person at least the oldest age it names. Not one that also agrees to terms, which is the
  // user's to give.
  {
    id: "ageAffirmation",
    ask: [/^(?!.*\b(terms|agree|consent|authori[sz]e)\b).*\bi(['’]m| am) (at least )?\d{2}\+? (years|yrs)( of age| old)?( or older)?\b/],
    controls: CHECKBOX,
    answer: (p, f) => {
      const ages = [...f.label.matchAll(/\b(\d{2})\+? (years|yrs)\b/gi)].map((m) => Number(m[1]));
      return ages.length && ageOn(p.dateOfBirth, new Date()) >= Math.max(...ages) ? { kind: "check" } : null;
    },
  },

  // Identity
  {
    id: "ssnLast4",
    ask: [/(last|final) (4|four)\b.*(ssn|social)/, /(ssn|social).*(last|final) (4|four)\b/],
    controls: TEXT,
    answer: (p) => text(p.ssn.slice(-4)),
  },
  {
    id: "ssn",
    ask: [/social security/, /\bssn\b/, /taxpayer id/, /\bitin\b/, /\btin\b/],
    controls: TEXT,
    answer: (p) => text(p.ssn),
  },
  // A code the site sent by text or email (Upgrade's "passcode input digit 1"): only the
  // user has it. Before "accountPassword", which "passcode" would otherwise match.
  {
    id: "oneTimeCode",
    // Dick's: "Enter the 6-digit code". Harris Teeter's boxes, one per digit: "Digit 1 of 6".
    ask: [/one.?time/, /\botp\b/, /verification code/, /(pass|security|access) ?code.*\bdigit\b/, /\bdigit\b.*(pass|security|access) ?code/, /\b\d[- ]?digit code\b/, /^digit \d of \d\b/],
    controls: TEXT,
    answer: () => null,
  },
  // An account's security question and its answer (Royal Caribbean's "Select one security
  // question" and "Answer"): the user picks one and answers it, so it isn't guessed. Before
  // "accountPassword", since sites use them to reset a password.
  {
    id: "securityQuestion",
    ask: [/\b(security|secret|challenge)[ _-]?(question|answer)/],
    controls: TEXT_OR_CHOICE,
    // The question whose wording has every word the profile names ("first pet"); then its answer.
    answer: (p, f) => {
      if (f.control === "text") return p.securityAnswer ? text(p.securityAnswer) : null;
      const words = p.securityQuestion.toLowerCase().split(/[^a-z0-9']+/).filter(Boolean);
      return words.length ? choice({ test: (o) => words.every((w) => o.toLowerCase().includes(w)) }) : null;
    },
  },
  // After the SSN rules: some sites mask the SSN as a password field. Not autocomplete's
  // "new-password", which sites put on other boxes to keep browsers from autofilling them
  // (OneMain's street address). The saved password only ever goes into a password box.
  {
    id: "accountPassword",
    // Also a label that runs straight into a hint: Best Buy's reads 'Passwordex. "Nine+twelve=21"'.
    // Carnival's box has no label, only the id "accountSetupPassword".
    ask: [/(?<!(new|current)-)\bpassword\b/, /^password/, /\bpasscode\b/, /[a-z]password\b/],
    controls: TEXT,
    answer: (p, f) => (p.accountPassword && f.inputType === "password" ? text(p.accountPassword) : null),
  },
  {
    id: "noMiddleName",
    ask: [/no middle (name|initial)/, /(don.?t|do not) have a middle/],
    controls: CHECKBOX,
    answer: (p) => (p.middleName ? { kind: "leave" } : { kind: "check" }),
  },
  {
    id: "middleInitial",
    ask: [/middle initial/, /^mi\b/, /^m\.\s?i\.(\s|\||$)/],
    controls: TEXT,
    answer: (p) => (p.middleName ? text(p.middleName[0]!) : { kind: "leave" }),
  },
  {
    id: "middleName",
    ask: [/middle.?name/, /\bmname\b/],
    controls: TEXT,
    answer: (p) => (p.middleName ? text(p.middleName) : { kind: "leave" }),
  },
  // A name suffix, not a phone number's last box (Upgrade's id for "last 4 digits" says suffix).
  // Left empty without one: it is never part of the first or last name.
  {
    id: "suffix",
    ask: [/^(?!.*\bphone\b).*\bsuffix\b/],
    controls: TEXT_OR_CHOICE,
    answer: (p, f) => (!p.nameSuffix ? leave() : f.control === "text" ? text(NAME_SUFFIX_TEXT[p.nameSuffix]) : choice(NAME_SUFFIX[p.nameSuffix])),
  },
  // Carnival, Anthropologie, Free People.
  {
    id: "gender",
    ask: [/\bgender\b/, /^sex\b/],
    controls: CHOICE,
    answer: (p) => (p.gender ? choice(GENDER[p.gender]) : null),
  },
  // A name's title (Vacations To Go: Mr., Ms., Mrs., Miss, Dr., "No Title Please"). Not a job title.
  {
    id: "namePrefix",
    ask: [/^(?!.*\bjob\b)(title|salutation|prefix|name prefix|honorific)\b/, /\bhonorific-prefix\b/],
    controls: CHOICE,
    answer: (p) => (p.namePrefix ? choice(NAME_PREFIX[p.namePrefix]) : null),
  },
  // One box for both (Newegg's "First and Last Name"). Before "firstName" and "lastName".
  {
    id: "firstAndLastName",
    ask: [/\bfirst (and|&) last name\b/, /\bfirst.{0,6}last name\b/],
    controls: TEXT,
    answer: (p) => text(`${p.firstName} ${p.lastName}`),
  },
  {
    id: "firstName",
    ask: [/first.?name/, /given.?name/, /\bfname\b/, /legal first/],
    controls: TEXT,
    answer: (p) => text(p.firstName),
  },
  {
    id: "lastName",
    ask: [/last.?name/, /family.?name/, /\blname\b/, /surname/, /legal last/],
    controls: TEXT,
    answer: (p) => text(p.lastName),
  },
  // OneMain asks for the employer's name once "Employed" is picked. Not in the profile. Before
  // "fullName", which "Name of your current employer" would otherwise match.
  {
    id: "employerName",
    ask: [/\b(employer|company)('?s)? name\b/, /\bname of (your )?(current )?(employer|company)\b/],
    controls: TEXT,
    answer: (p) => (p.employerName ? text(p.employerName) : null),
  },
  {
    id: "fullName",
    ask: [/full name/, /legal name/, /^name\b/, /^your name/],
    controls: TEXT,
    answer: (p) => text(`${p.firstName} ${p.lastName}`),
  },
  // A birthday asked in parts: Sephora's Month and Day dropdowns (autocomplete "bday-month" and
  // "bday-day"), Royal Caribbean's "Month" and "Day" dropdowns and "Year" box under one "Date of
  // birth" label, OneMain's boxes named "date[applicant[birth_date][month]]", Bath & Body Works'
  // dropdowns named "birthday--month". Before "dateOfBirth", which would type the whole date.
  {
    id: "birthMonth",
    ask: [/bday-month/, /\bbirth(day|date)? month\b/, /\bmonth of birth\b/, /^(month|mm)\b.*\b(birth|dob)/, /\b(birth|dob)[ _-]?month\b/, /^month\s*(\||$).*birth/, /birth(day|[\s_]?date)?[\s_\-[\]]+month\b/],
    controls: TEXT_OR_CHOICE,
    answer: (p, f) => {
      const month = Number(p.dateOfBirth.slice(5, 7));
      if (f.control === "text") return text(String(month).padStart(2, "0"));
      const name = MONTHS[month - 1]!;
      // Any start of the name from 3 letters ("Sep", "Sept", "September") or the number.
      return choice({ test: (o) => {
        const t = o.trim().toLowerCase().replace(/\.$/, "");
        return [String(month), String(month).padStart(2, "0")].includes(t) || (t.length >= 3 && name.startsWith(t));
      } });
    },
  },
  {
    id: "birthDay",
    // Holland America's day box says only "Birth Date", but its placeholder (last in the haystack) is "DD".
    // Not a box asking for the whole date, whatever its autocomplete says (Six Flags' "Birthday*",
    // MM/DD/YYYY, marked "bday-day").
    ask: [/^(?!.*\bmm ?\/ ?dd ?\/ ?yy(yy)?\b).*bday-day/, /\bbirth(day|date)? day\b/, /\bday of birth\b/, /^(day|dd)\b.*\b(birth|dob)/, /\b(birth|dob)[ _-]day\b/, /\bdob_?day\b/, /^day\s*(\||$).*birth/, /birth(day|[\s_]?date)?[\s_\-[\]]+day\b/, /\b(birth|dob).*\| dd$/],
    controls: TEXT_OR_CHOICE,
    answer: (p, f) => {
      const day = Number(p.dateOfBirth.slice(8, 10));
      return f.control === "text" ? text(String(day).padStart(2, "0")) : choice({ test: (o) => /^\d{1,2}$/.test(o.trim()) && Number(o) === day });
    },
  },
  // American Eagle's day dropdown, named and id'd only "birthDay" (beside "birthMonth"). A list
  // can't hold a whole date, so a list called just "birthday" is its day; a box so called is the date.
  {
    id: "birthDay",
    ask: [/^birthday( \| birthday)*$/],
    controls: CHOICE,
    answer: (p) => {
      const day = Number(p.dateOfBirth.slice(8, 10));
      return choice({ test: (o) => /^\d{1,2}$/.test(o.trim()) && Number(o) === day });
    },
  },
  {
    id: "birthYear",
    ask: [/bday-year/, /\bbirth(day|date)? year\b/, /\byear of birth\b/, /^(year|yyyy|yy)\b.*\b(birth|dob)/, /\b(birth|dob)[ _-]?year\b/, /^year\s*(\||$).*birth/, /birth(day|[\s_]?date)?[\s_\-[\]]+year\b/],
    controls: TEXT_OR_CHOICE,
    answer: (p, f) => {
      const year = p.dateOfBirth.slice(0, 4);
      return f.control === "text" ? text(year) : choice({ test: (o) => o.trim() === year });
    },
  },
  // A birthday without the year, in one box (Ulta's "Date of birth (optional)", placeholder
  // "MM/DD"): typing the whole date leaves the year cut off. Before "dateOfBirth".
  {
    id: "birthMonthDay",
    ask: [/\b(birth|dob|bday).*(\| |\()mm ?\/ ?dd($| \||\))/],
    controls: TEXT,
    answer: (p) => text(`${p.dateOfBirth.slice(5, 7)}/${p.dateOfBirth.slice(8, 10)}`),
  },
  {
    id: "dateOfBirth",
    // Converse names its date box "dwfrm_profile_customer_dob".
    ask: [/birth/, /(\b|_)dob\b/, /birthday/, /\bbday\b(?!-)/],
    controls: TEXT,
    answer: (p, f) => text(f.inputType === "date" ? p.dateOfBirth : formatDob(p.dateOfBirth)),
  },

  // Contact
  { id: "email", ask: [/e-?mail/], controls: TEXT, answer: (p) => text(p.email) },
  // A username the sign-up asks you to choose (Southwest's "Username", "Create a username", "Screen
  // name", "Choose your user ID"): the profile's, else the user's. After "email", so a box that
  // takes an email too ("Email or username", "User ID or email") is the email's, and known by the
  // label's own wording, not a name or autocomplete of "username", which email boxes carry too.
  // Nor "Username or phone number", which a sign-in box asks.
  {
    id: "username",
    ask: [/^((create|choose|pick|enter|select|set up|make) )?((a|an|your) )?(new |public )?(user ?name|user ?id|screen ?name)\b(?! *(or|\/|&)\b)/],
    controls: TEXT,
    // A box that takes only an email address wants the email.
    answer: (p, f) => (f.inputType === "email" ? text(p.email) : p.username ? text(p.username) : null),
  },
  // A second number and its type (Synchrony's optional "Alternate Phone", with Home, Cell or
  // Business radios): the profile holds one number, which belongs in the primary box.
  // Before "phone" and "phoneType".
  {
    id: "alternatePhone",
    ask: [/\b(alternate|alternative|secondary|additional|other|second) (phone|number|tel)/],
    controls: TEXT_OR_CHOICE,
    answer: () => ({ kind: "leave" }),
  },
  // Before "phone": the profile's number is a personal one, not a work line.
  // The employer's number when the profile has one; otherwise left empty, or to the user if required.
  {
    id: "workPhone",
    ask: [/\bwork (phone|number|tel)/, /\b(business|office) (phone|number)/, /\bemployer.?s? (phone|number)/, /phone \(work\)/],
    controls: TEXT,
    answer: (p, f) => (p.employerPhone ? text(p.employerPhone) : f.required ? null : { kind: "leave" }),
  },
  // A number split into boxes (Upgrade: "Primary Phone Number area code", "... first 3
  // digits", "... last 4 digits"): each box gets its part. Before "phone".
  // The country calling code before the number: the profile's number is a US one. Only Costa's
  // react-select lookup so far, labelled just "Prefix" and listing "USA (001)" (elsewhere a bare
  // "Prefix" can be a name prefix, and other sites' "Country code" waits for the user).
  {
    id: "phoneCountryCode",
    ask: [/^prefix \| react-select/],
    controls: TEXT_OR_CHOICE,
    answer: (_p, f) => {
      const us = /^(\+?1|001|(the )?(united states( of america)?|usa?|u\.s\.(a\.)?) ?\((\+?1|001)\)|\+?1 ?\(?(united states|usa?)\)?)$/i;
      return f.control === "text" ? text("United States", [us], ["USA"]) : choice(us);
    },
  },
  // Not one box for the area code and the rest (Delta's "Area Code + Phone #"): the whole number.
  { id: "phoneAreaCode", ask: [/area code(?!\s*(\+|and|&|plus)\s*(phone|number|#))/], controls: TEXT, answer: (p) => text(p.phone.slice(0, 3)) },
  { id: "phonePrefix", ask: [/phone.*\b(first|middle) (3|three)\b/, /phone.*\b(prefix|exchange)\b/], controls: TEXT, answer: (p) => text(p.phone.slice(3, 6)) },
  { id: "phoneLineNumber", ask: [/phone.*\b(last|final) (4|four)\b/, /phone.*\bline number\b/], controls: TEXT, answer: (p) => text(p.phone.slice(6)) },
  // The dialing code chosen beside a phone box (Urban Outfitters' "Country Code"): the profile's
  // number is a US one, so +1, named as the US or alone. Not Canada's or another +1 country's.
  {
    id: "phoneCountryCode",
    ask: [/country.?code/, /country\/region code/, /calling code/, /dial(l?ing)? code/],
    controls: CHOICE,
    answer: () => choice({
      // "+1", or a bare 1 in brackets (Delta's "United States (1)"), or the US by name alone in a
      // list of countries' names (MGM's "Country code").
      test: (o) => ((/\+\s?1(?![\d-])/.test(o) || /\(\s?1\s?\)/.test(o)) && !/[a-z]{2,}/i.test(o.replace(/\b(us|usa|u\.s\.(a\.)?|united states( of america)?)\b/gi, "")))
        || /^(the )?united states( of america)?( \(the\))?$/i.test(o.trim()),
    }),
  },
  // Where a form has a box per kind of phone (Princess: "Mobile phone", "Home phone"), only the
  // profile's kind gets the number, unless the other box is required.
  {
    id: "phone",
    ask: [/phone/, /mobile/, /\btel\b/, /\bcell\b/],
    controls: TEXT,
    answer: (p, f) => {
      const kind = /\b(mobile|cell)\b/.test(f.label.toLowerCase()) ? "mobile" : /\bhome\b/.test(f.label.toLowerCase()) ? "home" : null;
      return kind && p.phoneType && kind !== p.phoneType && !f.required ? { kind: "leave" } : text(p.phone);
    },
  },
  // Home, cell or business: the profile doesn't say which kind of number it holds.
  {
    id: "phoneType",
    ask: [/phone (number )?type/, /type of (phone|number)/, /kind of (phone|number)/, /is this (a )?(home|cell|mobile)/],
    controls: CHOICE,
    answer: (p) => (p.phoneType ? choice(PHONE_TYPE[p.phoneType]) : null),
  },
  // Regions' "This is not a mobile phone number" checkbox under the phone box: ticked for a
  // home or work number, left alone for a mobile, and left to the user when the type isn't set.
  {
    id: "notMobilePhone",
    ask: [/\bnot an? (mobile|cell)/],
    controls: CHECKBOX,
    answer: (p) => (!p.phoneType ? null : p.phoneType === "mobile" ? { kind: "leave" } : { kind: "check" }),
  },

  // Address
  {
    id: "addressLine2",
    // Not a street box that merely invites the unit too: Upgrade's "Home address (APT#, Unit, Suite, Etc.)".
    ask: [/^(?!(home|residential|street|physical|current|primary|permanent) address\b).*(\bapt\b|apartment|suite|\bunit\b)/, /address.?line.?2/, /^address\s*(line\s*)?(2|two)\b/, /address-line2/, /address2/],
    controls: TEXT,
    answer: (p) => text(p.addressLine2),
  },
  {
    id: "addressLine1",
    ask: [/street/, /address.?line.?1/, /address-line1/, /address1/, /(residential|home|physical|current|primary|permanent) address/, /^address\b/],
    controls: TEXT,
    answer: (p) => streetAnswer(p),
  },
  // One box for both, e.g. Synchrony's "City & State": must come before "city".
  {
    id: "cityState",
    ask: [/city\s*(&|and|\/|,)\s*state/, /city,? st\b/],
    controls: TEXT,
    answer: (p) => text(`${p.city}, ${p.state}`),
  },
  // Not a vet or clinic search that also takes a city (Pets Best's "Primary Veterinarian").
  { id: "city", ask: [/^(?!.*(veterinar|\bvets?\b|hospital|clinic)).*\bcity\b/, /^(?!.*(veterinar|\bvets?\b|hospital|clinic)).*\btown\b/, /address-level2/], controls: TEXT, answer: (p) => text(p.city) },
  {
    id: "state",
    ask: [/\bstate\b/, /address-level1/],
    controls: TEXT_OR_CHOICE,
    answer: (p, f) => (f.control === "text" ? text(p.state) : choice(new RegExp(`^(${p.state}|${escape(stateName(p.state))})$`, "i"))),
  },
  { id: "zip", ask: [/\bzip/, /postal/], controls: TEXT, answer: (p) => text(p.zip) },
  // Where the profile's US address is (Royal Caribbean: "Country/Region of residence"). Not a
  // country of citizenship, birth or a passport's, which the address doesn't tell.
  {
    id: "country",
    // Nor a phone number's country code, nor a "country and language" for marketing (Sephora's).
    ask: [/^(?!.*(citizen|national|birth|born|passport|issu|another|other country|code|language)).*\bcountry\b/],
    // Not "US Minor Outlying Islands" or "U.S. Virgin Islands"; Zumiez's phone country list reads
    // "United States +1". Also a lookup box (Costa's react-select "Country of residence").
    controls: TEXT_OR_CHOICE,
    answer: (_p, f) => (f.control === "text" ? text("United States", [US_COUNTRY], ["USA"]) : choice(US_COUNTRY)),
  },

  // Money and work
  // Before "employmentStatus", which "source of income" would match: whether income
  // comes from benefits (disability, retirement, Social Security) isn't in the profile.
  {
    id: "benefitIncome",
    ask: [/income.*\b(disability|retirement|social security|pension)/, /\b(disability|retirement|social security|pension)\b.*income/],
    controls: CHOICE,
    answer: (p) => (p.benefitIncome ? yesNo(p.benefitIncome) : null),
  },
  // Surge: "Total Other Monthly Expenses", besides housing. Before "housingPayment".
  {
    id: "monthlyExpenses",
    ask: [/\b(other|total) (other )?monthly (expenses|bills|obligations|debts?)\b/, /\bmonthly (expenses|bills|obligations)\b(?!.*(rent|mortgage|housing))/],
    controls: TEXT,
    answer: (p) => (p.monthlyExpenses === null ? null : text(String(p.monthlyExpenses))),
  },
  {
    id: "housingPayment",
    ask: [/monthly.*(rent|housing|mortgage)/, /(rent|mortgage).*(payment|amount|monthly|per month|cost)/, /housing (payment|cost|expense)/],
    controls: TEXT,
    answer: (p) => text(String(p.monthlyHousingPayment)),
  },
  // Must come before "income": answering it with total income would misreport.
  { id: "otherIncome", ask: [/(other|additional|supplemental|extra) (annual |yearly |monthly )?income/, /non.?employment income/], controls: TEXT, answer: () => null },
  // The profile holds total (gross) income; typing it as net would overstate it. Also before "income".
  {
    id: "netIncome",
    ask: [/\bnet (annual |yearly |monthly )?income/, /income after tax/, /after.?tax income/, /take.?home (pay|income)/],
    controls: TEXT,
    answer: (p, f) =>
      p.netAnnualIncome === null ? null : text(String(/monthly|per month|a month/.test(f.haystack) ? Math.round(p.netAnnualIncome / 12) : p.netAnnualIncome)),
  },
  // Optional on the sites seen so far: left for the user rather than guessed.
  {
    id: "requestedCreditLine",
    ask: [/requested credit (line|limit)/, /credit (line|limit) request/, /desired credit (line|limit)/, /initial purchase amount/],
    controls: TEXT,
    answer: () => ({ kind: "leave" }),
  },
  // How much to borrow and what for are choices made for each application, not profile facts.
  {
    id: "loanAmount",
    ask: [/loan amount/, /desired ?amount/, /amount (you('d| would) like )?to borrow/, /how much (would you like|do you want|do you need) to borrow/],
    controls: TEXT,
    answer: (p) => (p.loanAmount ? text(String(p.loanAmount)) : null),
  },
  {
    id: "loanPurpose",
    ask: [/loan purpose/, /purpose of (the |your |this )?loan/, /what (is|will) (the|this|your) loan (for|be used for)/],
    controls: ["text", "select", "radio"],
    answer: (p, f) => (!p.loanPurpose ? null : f.control === "text" ? text(LOAN_PURPOSE_TEXT[p.loanPurpose]) : choice(LOAN_PURPOSE[p.loanPurpose])),
  },
  // A self-rated credit score (Bankrate's CardMatch: "What’s your credit score?", "Excellent
  // (740-850)" ... "I’m not sure"; MoneyLion's approximate score): the profile has no score, so
  // "I'm not sure" or "I don't know" where the site offers it, else the user answers it.
  {
    id: "creditScoreBand",
    ask: [/what['’]?s your (estimated |approximate )?credit score/, /\b(estimated|approximate|self-?reported) credit score\b/, /\bcredit score (range|band)\b/, /how (would you rate|do you rate|is|['’]s) your credit\b/],
    controls: CHOICE,
    answer: () => choice(/^(i['’]?m |i am )?(not sure|unsure)\b|^(i )?don['’]t know\b/i),
  },
  // U.S. Bank: "Would you like to transfer a balance?" Also a choice for each application.
  {
    id: "balanceTransfer",
    ask: [/transfer (a |your )?balance/, /balance transfer/],
    controls: CHOICE,
    answer: (p) => (p.balanceTransfer ? yesNo(p.balanceTransfer) : null),
  },
  {
    id: "monthlyIncome",
    // Also "Monthly household income", "Gross monthly pre-tax income", "Income (monthly)".
    ask: [/\bmonthly\b[\w\s-]{0,25}\bincome\b/, /\bincome\b[^|]{0,25}\b(per|a|each|every) month\b/, /\bincome\b[^|]{0,25}\bmonthly\b/, /monthly (salary|earnings|pay)\b/],
    controls: TEXT,
    answer: (p) => text(String(Math.round(p.annualIncome / 12))),
  },
  {
    id: "annualIncome",
    ask: [/income/, /salary/, /earnings/, /gross pay/, /how much do you (make|earn)/],
    controls: TEXT,
    answer: (p) => text(String(p.annualIncome)),
  },
  {
    id: "occupation",
    ask: [/occupation/, /job title/, /profession/, /line of work/, /what do you do/, /\bposition\b/],
    controls: ["text", "select"],
    answer: (p, f) => {
      const exact = new RegExp(`^${escape(p.occupation)}$`, "i");
      const contains = new RegExp(escape(p.occupation), "i");
      if (f.control === "text") return text(p.occupation, [exact, contains]);
      // A list of categories (U.S. Bank's): the profile's job category, else the job title itself.
      if (!p.jobCategory) return choice(contains);
      const category = answerKey(p.jobCategory);
      return choice({ test: (o) => answerKey(o) === category || answerKey(o).startsWith(category) || contains.test(o) });
    },
  },
  {
    id: "education",
    // Sites often show only the options, so the option wording counts as the question too.
    ask: [/education/, /highest (level|degree)/, /high school/, /bachelor/, /\bdegree\b/],
    controls: CHOICE,
    answer: (p) => (p.education ? choice(EDUCATION[p.education]) : { kind: "leave" }),
  },
  {
    id: "employmentLength",
    ask: [/how long.*\b(employer|job|employed|company|position)/, /time (at|with) (your )?(current |present )?(employer|job|company)/, /(length of|years of|years at|years with) (your )?(current )?(employment|employer|job)/, /employment (length|duration)/],
    controls: CHOICE,
    answer: (p) => {
      if (!p.employmentLength) return null;
      const years = EMPLOYMENT_YEARS[p.employmentLength];
      return choice({ test: (o) => { const r = tenureRange(o); return !!r && years >= r[0] && years < r[1]; } });
    },
  },
  // Bank of America: "Are you a student?" A student employment status says yes; any other
  // status doesn't say no (people work while studying), so then the user answers. Regions
  // asks with an "I am a student" checkbox instead.
  {
    id: "student",
    ask: [/\bare you (currently )?(an? )?((full|part).?time )?(college |university )?student\b/, /\bstudent status\b/, /^i am (currently )?an? ((full|part).?time )?(college |university )?student\b/],
    controls: [...CHOICE, "checkbox"],
    answer: (p, f) => {
      // The profile's answer, else a student employment status (working doesn't rule out studying).
      const student = p.student || (p.employmentStatus === "student" ? "yes" : "");
      if (!student) return null;
      return f.control === "checkbox" ? { kind: student === "yes" ? "check" : "leave" } : yesNo(student);
    },
  },
  {
    id: "employmentStatus",
    // U.S. Bank: "Source of annual income".
    ask: [/employ/, /work status/, /job status/, /source of (\w+ )?income/, /income source/],
    controls: CHOICE,
    answer: (p) => choice(EMPLOYMENT[p.employmentStatus]),
  },
  {
    id: "housingStatus",
    ask: [/rent or own/, /own or rent/, /housing (status|situation)/, /residen(ce|tial|cy) (status|type)/, /do you (rent|own)/, /living situation/, /home ownership/, /(^|\| )housing( type)?\s*(\||$)/],
    controls: CHOICE,
    answer: (p) => choice(HOUSING[p.housingStatus]),
  },
  {
    id: "bankAccounts",
    ask: [/bank account/, /checking/, /savings account/, /banking/],
    controls: CHOICE,
    answer: (p, f) => {
      // Asked as yes or no (Continental Finance: "Do you have a checking/saving account or debit
      // card?"): yes when the profile has one of the accounts it names.
      const asked = { checking: /checking/.test(f.haystack), savings: /saving/.test(f.haystack) };
      const has = { checking: /checking/.test(p.bankAccounts), savings: /savings/.test(p.bankAccounts) };
      const anyNamed = asked.checking || asked.savings;
      const yes = anyNamed ? (asked.checking && has.checking) || (asked.savings && has.savings) : p.bankAccounts !== "none";
      // A debit card can come without a bank account, which the profile doesn't tell.
      if (!yes && /debit card/.test(f.haystack)) return null;
      return choice({ test: (o) => (YES.test(o) || NO.test(o) ? (yes ? YES : NO).test(o) : BANK[p.bankAccounts].test(o)) });
    },
  },
  {
    id: "cashAdvance",
    ask: [/cash advance/],
    controls: CHOICE,
    answer: (p) => yesNo(p.cashAdvance),
  },
  // Mission Lane: "Have you used credit repair services before?" Not in the profile.
  { id: "creditRepair", ask: [/credit repair/], controls: CHOICE, answer: (p) => (p.creditRepair ? yesNo(p.creditRepair) : null) },
  // OneMain: "Do you have a car or other vehicle?" (paid off, leased, auto loan or none). Not in the profile.
  {
    id: "vehicle",
    ask: [/\b(have|own) a (car|vehicle)\b/, /\bcar or (other )?vehicle\b/, /\b(car|vehicle).?ownership\b/],
    controls: CHOICE,
    answer: (p) => (p.vehicle ? choice(VEHICLE[p.vehicle]) : null),
  },
  // Bank of America: "What kind of card are you interested in?"
  {
    id: "cardPreference",
    ask: [/\b(kind|type) of (credit )?card\b/, /\bcard (are you )?(most )?interested in\b/],
    controls: CHOICE,
    // No preference is "Building credit" where a site offers no such choice (the captain's rule).
    answer: (p) => (!p.cardPreference ? null : p.cardPreference === "no-preference" ? choice(CARD_PREFERENCE["no-preference"], CARD_PREFERENCE["building-credit"]) : choice(CARD_PREFERENCE[p.cardPreference])),
  },

  // Citizenship: "another country" first, since its wording also mentions citizenship.
  {
    id: "otherCitizenship",
    ask: [/another country/, /other country/, /dual (citizen|national)/, /(additional|other|second|foreign) citizenship/, /citizen(ship)? (of|in) (another|any other|a different)/],
    controls: CHOICE,
    answer: (p) => yesNo(p.otherCitizenship),
  },
  {
    id: "usCitizen",
    ask: [/u\.?\s?s\.? citizen/, /united states citizen/, /citizen of the (u\.?s|united states)/, /\bus citizenship/, /american citizen/, /citizenship status/],
    controls: CHOICE,
    // Not "Non U.S. Citizen" (Regions), which also says "U.S. Citizen".
    answer: (p) =>
      p.usCitizen === "yes"
        ? choice(/^yes\b|^(?!.*\bnon\b|.*\bnot\b).*(u\.?\s?s\.?|united states) citizen/i)
        : choice(/^(no|n)\b|\bnon[- ]?(u\.?\s?s\.?|united states)?\s?citizen|\bnot an? (u\.?\s?s\.? |united states )?citizen/i),
  },
  {
    id: "preferredLanguage",
    ask: [/language/, /spanish/, /espa[ñn]ol/],
    controls: CHOICE,
    answer: (p) => choice(LANGUAGE[p.preferredLanguage]),
  },
];

/**
 * Finds the question a field is asking, if any: a site's own questions first, then the global ones.
 * The global ones also read a label marked required by a leading asterisk without it ("*Username:"
 * at Furniture Row, "* Username:" at Universal Cycles), as their wording starts with the question.
 */
export function classify(field: FieldInfo, siteQuestions: readonly SiteQuestion[] = []): Question | null {
  const asks = (haystack: string) => (q: Question) => q.controls.includes(field.control) && q.ask.some((re) => re.test(haystack));
  const bare = field.haystack.replace(/^\*+\s*/, "");
  return siteQuestions.find(asks(field.haystack)) ?? QUESTIONS.find(asks(field.haystack)) ?? (bare !== field.haystack ? QUESTIONS.find(asks(bare)) : undefined) ?? null;
}

/**
 * A field as asked of the pet itself once its name is typed ("How old is Max?", "What breed is
 * Max?" on ASPCA's second step): read as asking of "your pet", which the pet questions know.
 */
function byPetName(field: FieldInfo, profile: Profile): FieldInfo {
  const name = profile.petName.trim();
  if (name.length < 2) return field;
  const re = new RegExp(`\\b${escape(name)}\\b`, "gi");
  if (!re.test(field.haystack)) return field;
  const said = (s: string) => s.replace(re, "your pet");
  return { ...field, label: said(field.label), question: said(field.question), haystack: said(field.haystack) };
}

/** The answer to give a field, plus what the field was recognised as. */
export function plan(asked: FieldInfo, profile: Profile, siteQuestions: readonly SiteQuestion[] = []): { question: string | null; answer: Answer | null; bundled?: true } {
  const field = byPetName(asked, profile);
  const question = classify(field, siteQuestions);
  // A box the site requires that agrees to its terms or privacy policy and also signs up for
  // marketing (First Progress': "... and agree to the First Progress Digital Privacy Policy I agree
  // to receive periodic marketing and account notification messages"): ticked, as nothing goes on
  // without it, and `bundled` says so for the log.
  if ((!question || question.id === "marketingConsent") && bundlesTerms(field)) return { question: "termsAgreement", answer: check(), bundled: true };
  const answer = question ? question.answer(profile, field) : null;
  if (answer) return { question: question!.id, answer };
  // A multiple-choice question the user answered on an earlier run (see SavedAnswer).
  const saved = field.control === "radio" || field.control === "select" ? savedAnswer(field, profile) : undefined;
  if (saved) return { question: question?.id ?? "savedAnswer", answer: choice({ test: (o) => o.trim().toLowerCase() === saved.toLowerCase() }) };
  return { question: question?.id ?? null, answer: null };
}

/**
 * A checkbox or switch that signs the user up for marketing: emails, newsletters, offers and
 * promotions, deals, marketing texts. Not one that joins a rewards program, nor service messages
 * (Delta's "email notifications", United's flight updates).
 */
const MARKETING: RegExp[] = [
  /\bmarketing\b/,
  /\bpromotion(s|al)?\b/,
  /\bnews ?letters?\b/,
  // KAYAK: "Email me KAYAK's favorite deals". Revolve: "receive all of our marketing emails".
  /\b(e-?mail|text) me\b/,
  // DSW: "Sign up for emails & get 10% off today!*". Sur La Table: "Sign up for emails to receive a special offer".
  // Ballard Designs: "Sign me up to receive emails."
  /\bsign (me )?up (for|to receive) (\S+ ){0,3}(e-?mails?|texts?|text messages|sms)\b/,
  // Rockler: "Sign up to receive exclusive offers + promotions". O'Reilly: "... email offers and special promotions".
  // Skechers: "I want to receive special email updates and coupons from Skechers".
  /\b(offers|deals|discounts|sales|coupons)\b.{0,40}\b(e-?mails?|texts?|text messages|sms|newsletters?)\b/,
  /\b(e-?mails?|texts?|text messages|sms|newsletters?)\b.{0,40}\b(offers|deals|discounts|sales|coupons)\b/,
  // Grandin Road: "I'd like to join Grandin Road's E-List for exclusive offers and product previews."
  /\b(special|exclusive|personali[sz]ed) (offers|deals)\b/,
  /\be-?list\b/,
  // Floor & Decor: "Get updates on the latest products, trends, and events".
  /\bupdates on (the )?latest\b/,
  // Kendra Scott: "Add me to the email list.". Teva: "Please add me to the TEVA (US) email list."
  /\b(e-?mail|mailing|text|sms) (list|club)\b/,
  /\bopt[ -]?in\b.{0,20}\b(e-?mails?|texts?|sms|offers|newsletters?)\b/,
  /\bkeep me (updated|informed|posted|in the loop)\b/,
  // Bose: "Yes, I would like to receive Bose emails and communications".
  /\b(would like|want|wish) to receive\b.{0,40}\b(e-?mails|newsletters?|communications)\b/,
];

/** A rewards program the box joins, which is more than marketing. */
const ENROLLS = /\b(join|enroll( in)?|become a member of|sign (me )?up for) (the |our )?(?!(e-?mail|text|sms|mailing) )(\S+ ){0,3}(rewards|loyalty|club|membership)\b/;

/**
 * Wording that agrees to more than marketing, which can make a box the site needs ticked: terms,
 * a privacy policy, an age (Journeys' text alerts box: "... I agree to the Terms of Use").
 */
const ALSO_AGREES = [
  /\b(agree|accept|consent|acknowledge)\w*\b.{0,80}\b(terms|conditions|privacy (policy|notice|statement)|program rules)\b/,
  /\b(read|reviewed),? (and|&) (agree|accept|understood)\b/,
  /\b\d{2}\+? (years|yrs|or (older|over))\b|\bof (legal )?age\b/,
];

/** A checkbox the site requires whose wording agrees to terms or a privacy policy, whatever else it signs up for. */
function bundlesTerms(field: FieldInfo): boolean {
  return field.control === "checkbox" && field.required === true && ALSO_AGREES.slice(0, 2).some((re) => re.test(field.haystack));
}

/**
 * Sign-ups only: the answer to give a field, by `plan`, except that creating the account agrees
 * to the site's terms, so a terms box is ticked, and that an optional marketing box (MARKETING)
 * is unticked, where the site ticks it. A marketing box the site marks required, or one that
 * agrees to terms or an age too (ALSO_AGREES), keeps the answer `plan` gives (usually none: left
 * as the site has it, or handed to the user when required and empty); `kept` says why.
 */
export function planSignUp(field: FieldInfo, profile: Profile, siteQuestions: readonly SiteQuestion[] = []): ReturnType<typeof plan> & { kept?: "required" | "unsure" } {
  // A sign-up asks for one address. Its boxes under a "Mailing Address" heading (Delta's, Choice
  // Hotels') are that address, not a second one to leave: only a box whose own label says
  // "mailing" is.
  const section = /\bmailing\b(?! list)/;
  if (field.control !== "checkbox" && section.test(field.question.toLowerCase()) && !section.test(field.label.toLowerCase())) {
    const unheaded = { ...field, question: "", haystack: field.haystack.split(" | ").filter((part) => part !== field.question.toLowerCase()).join(" | ") };
    const replanned = plan(unheaded, profile, siteQuestions);
    if (replanned.question !== "mailingAddress") return planSignUp(unheaded, profile, siteQuestions);
  }
  const planned = plan(field, profile, siteQuestions);
  if (planned.question === "termsAgreement") return { ...planned, answer: check() };
  // A site's own `uncheck()` stands, as any other answer of a site question.
  if ((planned.question !== null && planned.question !== "marketingConsent") || planned.answer?.kind === "uncheck") return planned;
  if (field.control !== "checkbox" || ENROLLS.test(field.haystack) || !MARKETING.some((re) => re.test(field.haystack))) return planned;
  if (field.required) return { ...planned, kept: "required" };
  if (ALSO_AGREES.some((re) => re.test(field.haystack))) return { ...planned, kept: "unsure" };
  return { question: "marketingConsent", answer: uncheck() };
}

/** The wording a saved answer is keyed by: a radio group's question, another control's label. */
export function questionText(field: Pick<FieldInfo, "control" | "label" | "question">): string {
  return field.control === "radio" ? field.question : field.label;
}

function savedAnswer(field: FieldInfo, profile: Profile): string | undefined {
  const key = answerKey(questionText(field));
  return key ? profile.savedAnswers.find((s) => s.question === key)?.answer : undefined;
}

const STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

/** A US state's name from its code ("WA" is "Washington"); another code as it is. */
export function stateName(code: string): string {
  return STATE_NAMES[code] ?? code;
}
