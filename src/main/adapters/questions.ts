import type { BankAccounts, EmploymentStatus, HousingStatus, Language, Profile, YesNo } from "../../shared/types";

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
}

export type Answer =
  /** Type this. `pick` ranks suggestions if the field turns out to be a lookup. */
  | { kind: "text"; text: string; pick?: RegExp[] }
  /** Choose the select option or radio whose text matches. */
  | { kind: "choice"; option: RegExp }
  /** Tick this checkbox. */
  | { kind: "check" }
  /** A known question we deliberately leave as the site has it. */
  | { kind: "leave" };

interface Question {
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

const text = (t: string, pick?: RegExp[]): Answer => ({ kind: "text", text: t, pick });
const choice = (option: RegExp): Answer => ({ kind: "choice", option });
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const YES = /^(yes|y|s[ií])\b/i;
const NO = /^(no|n)\b/i;
const yesNo = (v: YesNo): Answer => choice(v === "yes" ? YES : NO);

const HOUSING: Record<HousingStatus, RegExp> = {
  rent: /\brent/i,
  own: /\bown|mortgage|homeowner/i,
  other: /other|live with|family|rent.?free/i,
};

const EMPLOYMENT: Record<EmploymentStatus, RegExp> = {
  employed: /^(employed|full.?time|part.?time|employed by)/i,
  "self-employed": /self.?employed|business owner|own (my|a) business/i,
  unemployed: /unemployed|not employed|not working/i,
  retired: /retired/i,
  student: /student/i,
  other: /^other/i,
};

const BANK: Record<BankAccounts, RegExp> = {
  "checking-and-savings": /check\w*\s*(and|&|\+|\/)\s*sav|sav\w*\s*(and|&|\+|\/)\s*check|^both/i,
  checking: /^checking( account)?( only)?$|^checking only/i,
  savings: /^savings?( account)?( only)?$|^savings? only/i,
  none: /^none|^neither|^no\b|don.?t have|do not have/i,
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

/**
 * Ranks address suggestions: first the exact street in our city, then the
 * street with extra words (e.g. a direction Google adds) in our city. Never
 * a city-only match, which could be a different street.
 */
function addressSuggestionRanking(street: string, city: string): RegExp[] {
  const words = street.toLowerCase().replace(/[.,#]/g, " ").split(/\s+/).filter(Boolean);
  const pattern = words
    .map((w) => {
      const spellings = STREET_WORDS.find((group) => group.includes(w));
      return spellings ? `(?:${spellings.join("|")})\\.?` : escape(w);
    })
    .join("\\s+");
  const town = escape(city);
  return [new RegExp(`^${pattern}[\\s,]+${town}\\b`, "i"), new RegExp(`^${pattern}\\b.*\\b${town}\\b`, "i")];
}

function formatDob(iso: string): string {
  const [year, month, day] = iso.split("-");
  return `${month}/${day}/${year}`;
}

/** Ordered most-specific first: the first question whose phrasing matches wins. */
export const QUESTIONS: Question[] = [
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
    // A whole word: Synchrony's id for the home street box is "mailingAddress".
    ask: [/\bmailing\b/, /billing address/, /different address/],
    controls: ANY,
    answer: () => ({ kind: "leave" }),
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
  { id: "suffix", ask: [/\bsuffix\b/], controls: TEXT_OR_CHOICE, answer: () => ({ kind: "leave" }) },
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
  {
    id: "fullName",
    ask: [/full name/, /legal name/, /^name\b/, /^your name/],
    controls: TEXT,
    answer: (p) => text(`${p.firstName} ${p.lastName}`),
  },
  {
    id: "dateOfBirth",
    ask: [/birth/, /\bdob\b/, /birthday/],
    controls: TEXT,
    answer: (p, f) => text(f.inputType === "date" ? p.dateOfBirth : formatDob(p.dateOfBirth)),
  },

  // Contact
  { id: "email", ask: [/e-?mail/], controls: TEXT, answer: (p) => text(p.email) },
  { id: "phone", ask: [/phone/, /mobile/, /\btel\b/, /\bcell\b/], controls: TEXT, answer: (p) => text(p.phone) },
  // Home, cell or business: the profile doesn't say which kind of number it holds.
  {
    id: "phoneType",
    ask: [/phone (number )?type/, /type of (phone|number)/, /kind of (phone|number)/, /is this (a )?(home|cell|mobile)/],
    controls: CHOICE,
    answer: () => null,
  },

  // Address
  {
    id: "addressLine2",
    ask: [/\bapt\b/, /apartment/, /suite/, /\bunit\b/, /address.?line.?2/, /address-line2/, /address2/],
    controls: TEXT,
    answer: (p) => text(p.addressLine2),
  },
  {
    id: "addressLine1",
    ask: [/street/, /address.?line.?1/, /address-line1/, /address1/, /(residential|home|physical|current|primary|permanent) address/, /^address\b/],
    controls: TEXT,
    answer: (p) => {
      // Only the street is typed; the site's lookup supplies city, state and ZIP.
      const street = p.addressLine1.split(",")[0]!.trim();
      return text(street, addressSuggestionRanking(street, p.city));
    },
  },
  // One box for both, e.g. Synchrony's "City & State": must come before "city".
  {
    id: "cityState",
    ask: [/city\s*(&|and|\/|,)\s*state/, /city,? st\b/],
    controls: TEXT,
    answer: (p) => text(`${p.city}, ${p.state}`),
  },
  { id: "city", ask: [/\bcity\b/, /\btown\b/, /address-level2/], controls: TEXT, answer: (p) => text(p.city) },
  {
    id: "state",
    ask: [/\bstate\b/, /address-level1/],
    controls: TEXT_OR_CHOICE,
    answer: (p, f) => (f.control === "text" ? text(p.state) : choice(new RegExp(`^(${p.state}|${escape(stateName(p.state))})$`, "i"))),
  },
  { id: "zip", ask: [/\bzip/, /postal/], controls: TEXT, answer: (p) => text(p.zip) },

  // Money and work
  {
    id: "housingPayment",
    ask: [/monthly.*(rent|housing|mortgage)/, /(rent|mortgage).*(payment|amount|monthly|per month|cost)/, /housing (payment|cost|expense)/],
    controls: TEXT,
    answer: (p) => text(String(p.monthlyHousingPayment)),
  },
  // Must come before "income": answering it with total income would misreport.
  { id: "otherIncome", ask: [/other income/, /additional income/, /non.?employment income/], controls: TEXT, answer: () => null },
  // The profile holds total (gross) income; typing it as net would overstate it. Also before "income".
  {
    id: "netIncome",
    ask: [/\bnet (annual |yearly |monthly )?income/, /income after tax/, /after.?tax income/, /take.?home (pay|income)/],
    controls: TEXT,
    answer: () => null,
  },
  // Optional on the sites seen so far: left for the user rather than guessed.
  {
    id: "requestedCreditLine",
    ask: [/requested credit (line|limit)/, /credit (line|limit) request/, /desired credit (line|limit)/, /initial purchase amount/],
    controls: TEXT,
    answer: () => ({ kind: "leave" }),
  },
  {
    id: "monthlyIncome",
    ask: [/monthly (gross )?income/, /income (per|a|each) month/, /monthly (salary|earnings|pay)/],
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
      return f.control === "text" ? text(p.occupation, [exact, contains]) : choice(contains);
    },
  },
  {
    id: "employmentStatus",
    ask: [/employ/, /work status/, /job status/, /source of income/, /income source/],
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
    answer: (p) => choice(BANK[p.bankAccounts]),
  },
  {
    id: "cashAdvance",
    ask: [/cash advance/],
    controls: CHOICE,
    answer: (p) => yesNo(p.cashAdvance),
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
    answer: (p) => (p.usCitizen === "yes" ? choice(/^yes\b|u\.?\s?s\.? citizen|united states citizen/i) : choice(NO)),
  },
  {
    id: "preferredLanguage",
    ask: [/language/, /spanish/, /espa[ñn]ol/],
    controls: CHOICE,
    answer: (p) => choice(LANGUAGE[p.preferredLanguage]),
  },
];

/** Finds the question a field is asking, if any. */
export function classify(field: FieldInfo): Question | null {
  return QUESTIONS.find((q) => q.controls.includes(field.control) && q.ask.some((re) => re.test(field.haystack))) ?? null;
}

/** The answer to give a field, plus what the field was recognised as. */
export function plan(field: FieldInfo, profile: Profile): { question: string | null; answer: Answer | null } {
  const question = classify(field);
  if (!question) return { question: null, answer: null };
  return { question: question.id, answer: question.answer(profile, field) };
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

function stateName(code: string): string {
  return STATE_NAMES[code] ?? code;
}
