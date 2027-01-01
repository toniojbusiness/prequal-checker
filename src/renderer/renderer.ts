import { translatePage, languagePicker } from "./language";
import { t, tf, tfn, formatDate, formatList, formatMoney, formatNumber, formatTime, language, localize, mark, tn, tr } from "../shared/i18n";
import { type Category, CATEGORIES, CATEGORY_ORDER } from "../shared/categories";
import { type BackgroundView, type IncomePeriod, JOB_CATEGORIES, REVEALABLE, type Revealable, NEEDS, needOf, needsYou, PASSWORD_NAMES, type Api, type GmailStatus, type Need, type OfferedAnswer, type ProfileInput, type ProfileLimit, type ProfileRef, type ProfilesView, type ProfileView, type RunState, type RunStatus, type PanelStatus, type PasswordVariant, PREQUAL_RESULTS, type SavedAnswer, type SiteAnswerInput, type SiteInfo, type SiteQuestionEntry, type SiteRecord, type SiteSection, inSection, sectionKind, SITE_SECTIONS, type SitesView, type Theme, EVERYTHING, type ResumePlan, type YoloGroupView, type YoloPlan, type YoloRun, type YoloScope, type YoloShare, type YoloSite, type YoloState, yoloLeft } from "../shared/types";
import { fitShares, splitShares } from "../shared/shares";
import { atProfileLimit, NO_PROFILE_LIMIT, profileLimitNote } from "../shared/plan";
import { initAccount } from "./account";
import { type AdminView, initAdmin } from "./admin";
import { initGate } from "./gate";
import { initGmail } from "./gmail";
import { initInboxCleanup } from "./inboxCleanup";
import { initHealth, type HealthCard } from "./health";
import { initProfiles, type ProfileSwitcher } from "./profiles";
import { initProfileCheck, type ProfileCheckUi } from "./profileCheck";
import { initPhone } from "./phone";
import { initSchedule, parallelNote } from "./schedule";
import { initTesters } from "./testers";
import { initBusiness } from "./business";
import { initOverview } from "./adminOverview";
import { initRuns } from "./adminRuns";
import { initSiteProblems } from "./siteProblems";
import { initCustomers } from "./customers";
import { initSiteRequests } from "./siteRequests";
import { initReport } from "./report";
import { initReports } from "./reports";
import { initSuggestSite } from "./suggestSite";
import { initPromotions } from "./promotions";
import { initSession } from "./session";
import { initUpdateRequired } from "./updateRequired";
import { initNotice } from "./notice";
import { initOffers, type OffersBoard } from "./offers";
import { initWelcomeOffers, type WelcomeList } from "./welcomeOffers";
import { initWhatsNew } from "./whatsNew";
import { initUpdates } from "./updates";
import { tally as joinTally } from "./text";
import { initVirtualList } from "./virtualList";
import { currentStep, FIRST_RUN_STEPS, type FirstRunState, type FirstRunStep, readFirstRun, stepsDone, testCandidates, testEnd, writeFirstRun } from "./firstRun";
import { newSince, readSeen, writeSeen } from "./seenSites";
import { leftText, rateText, sectionsOf, yoloProgress } from "../shared/yoloProgress";

declare global {
  interface Window {
    api: Api;
  }
}

const api = window.api;

const STATE_LABELS: Record<RunState, string> = {
  idle: t("Not run"),
  running: t("Running"),
  "needs-user": t("Needs you"),
  parked: t("Needs you"),
  "ready-to-submit": t("Ready to submit"),
  results: t("Results shown"),
  submitted: t("Submitted"),
  stopped: t("Stopped"),
  failed: t("Failed"),
  cancelled: t("Stopped"),
};

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el;
}

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {},
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

// Profile

type FieldSpec = {
  key: keyof ProfileInput;
  label: string;
  wide?: boolean;
  type?: string;
  placeholder?: string;
  autocomplete?: AutoFill;
  /** A line under the control saying what it is for. */
  hint?: string;
  /** Rendered as a dropdown. */
  options?: Array<[string, string]>;
  /** Rendered as option buttons. */
  radios?: Array<[string, string]>;
  /** A yearly income, entered monthly or yearly as this profile field says. */
  period?: "incomePeriod" | "netIncomePeriod";
};

const YES_NO: Array<[string, string]> = [["yes", t("Yes")], ["no", t("No")]];
const NOT_SET = t("Not set");
/** For optional questions: "Not set" leaves them to you on the site. */
const MAYBE_YES_NO: Array<[string, string]> = [["", NOT_SET], ...YES_NO];

const SECTIONS: Array<{ title: string; fields: FieldSpec[] }> = [
  {
    title: t("About you"),
    fields: [
      { key: "firstName", label: t("First name"), autocomplete: "given-name" },
      { key: "middleName", label: t("Middle name (optional)"), autocomplete: "additional-name" },
      { key: "lastName", label: t("Last name"), autocomplete: "family-name" },
      {
        key: "nameSuffix",
        label: t("Suffix (optional)"),
        options: [["", t("None")], ["jr", "Jr."], ["sr", "Sr."], ["ii", "II"], ["iii", "III"], ["iv", "IV"], ["v", "V"]],
      },
      { key: "dateOfBirth", label: t("Date of birth (optional)"), type: "date" },
      { key: "ssn", label: t("SSN (optional)"), type: "password", autocomplete: "off" },
      { key: "email", label: t("Email"), type: "email", wide: true, autocomplete: "email" },
      { key: "username", label: t("Username (optional)"), wide: true, autocomplete: "username", hint: t("Some sites ask you to choose one when you sign up. Leave it empty to choose it on each site.") },
      { key: "phone", label: t("Phone"), type: "tel", wide: true, autocomplete: "tel" },
      { key: "phoneType", label: t("Phone type"), wide: true, radios: [["mobile", t("Mobile")], ["home", t("Home")], ["work", t("Work")]] },
      { key: "accountPassword", label: t("Password for sites that need an account (optional, 8+ characters)"), type: "password", wide: true, autocomplete: "new-password" },
      { key: "accountPasswordNoSpecial", label: t("Password without special characters (optional, letters and digits only)"), type: "password", wide: true, autocomplete: "new-password" },
      {
        key: "accountPasswordLong", label: t("Long password (optional, 16+ characters)"), type: "password", wide: true, autocomplete: "new-password",
      },
      {
        key: "accountPasswordLongSpecial", label: t("Long password with a special character (optional, 15+ characters, one of !@#$%^&*)"), type: "password", wide: true, autocomplete: "new-password",
        hint: t("For sites that reject your main password. A sign-up uses the first of these four that fits the site's rules, and the site's row says which one."),
      },
    ],
  },
  {
    title: t("Home"),
    fields: [
      { key: "addressLine1", label: t("Street address"), wide: true, autocomplete: "address-line1" },
      { key: "addressLine2", label: t("Apt, suite (optional)"), wide: true, autocomplete: "address-line2" },
      { key: "city", label: t("City"), autocomplete: "address-level2" },
      { key: "state", label: t("State"), placeholder: t("e.g. WA"), autocomplete: "address-level1" },
      { key: "zip", label: t("ZIP"), autocomplete: "postal-code" },
      { key: "housingStatus", label: t("Housing"), options: [["rent", t("Rent")], ["own", t("Own")], ["other", t("Other")]] },
      { key: "monthlyHousingPayment", label: t("Monthly rent or mortgage ($)"), type: "number", wide: true },
    ],
  },
  {
    title: t("Work and money"),
    fields: [
      {
        key: "employmentStatus",
        label: t("Employment"),
        options: [
          ["employed", t("Employed")],
          ["self-employed", t("Self-employed")],
          ["unemployed", t("Unemployed")],
          ["retired", t("Retired")],
          ["student", t("Student")],
          ["other", t("Other")],
        ],
      },
      { key: "occupation", label: t("Occupation"), placeholder: t("e.g. Teacher") },
      {
        key: "employmentLength",
        label: t("Time with current employer"),
        wide: true,
        options: [["", NOT_SET], ["under-1", t("Less than 1 year")], ["1-2", t("1-2 years")], ["2-5", t("2-5 years")], ["5-plus", t("5+ years")]],
      },
      {
        key: "education",
        label: t("Highest level of education"),
        wide: true,
        options: [
          ["", t("Prefer not to say")],
          ["less-than-high-school", t("Less than a high school diploma")],
          ["high-school", t("High school diploma or GED")],
          ["some-college", t("Some college or associate degree")],
          ["bachelors", t("Bachelor's degree")],
          ["graduate", t("Advanced/Graduate degree")],
        ],
      },
      { key: "annualIncome", label: t("Income before tax ($)"), wide: true, period: "incomePeriod" },
      { key: "netAnnualIncome", label: t("Income after tax ($, optional)"), wide: true, period: "netIncomePeriod" },
      { key: "benefitIncome", label: t("Income mainly from disability, retirement or Social Security?"), wide: true, radios: YES_NO },
      {
        key: "bankAccounts",
        label: t("Bank accounts"),
        wide: true,
        radios: [["checking-and-savings", t("Checking & savings")], ["checking", t("Checking only")], ["savings", t("Savings only")], ["none", t("None")]],
      },
      { key: "cashAdvance", label: t("Plan to use the card for cash advances?"), wide: true, radios: YES_NO },
    ],
  },
  {
    title: t("Citizenship and language"),
    fields: [
      { key: "usCitizen", label: t("U.S. citizen?"), wide: true, radios: YES_NO },
      { key: "otherCitizenship", label: t("Citizenship in another country?"), wide: true, radios: YES_NO },
      { key: "preferredLanguage", label: t("Preferred language"), wide: true, radios: [["english", t("English")], ["spanish", t("Spanish")]] },
    ],
  },
  {
    title: t("More answers (optional: sites ask you these when not set)"),
    fields: [
      {
        key: "namePrefix",
        label: t("Title"),
        options: [["", NOT_SET], ["mr", "Mr."], ["ms", "Ms."], ["mrs", "Mrs."], ["miss", "Miss"], ["mx", "Mx."], ["dr", "Dr."], ["none", t("No title")]],
      },
      {
        key: "gender",
        label: t("Gender"),
        options: [["", NOT_SET], ["female", t("Female")], ["male", t("Male")], ["non-binary", t("Non-binary")], ["prefer-not", t("Prefer not to say")]],
      },
      { key: "monthlyExpenses", label: t("Other monthly bills ($)"), type: "number" },
      { key: "jobCategory", label: t("Job category"), wide: true, options: [["", NOT_SET], ...JOB_CATEGORIES.map((c): [string, string] => [c, tr(c)])] },
      { key: "employerName", label: t("Employer name"), wide: true, autocomplete: "organization" },
      { key: "employerPhone", label: t("Employer phone"), type: "tel", wide: true },
      { key: "student", label: t("Student?"), options: MAYBE_YES_NO },
      { key: "creditRepair", label: t("Used credit repair?"), options: MAYBE_YES_NO },
      { key: "politicallyExposed", label: t("Senior foreign political official, or related to one?"), wide: true, options: MAYBE_YES_NO },
      {
        key: "cardPreference",
        label: t("Kind of card wanted"),
        wide: true,
        options: [
          ["", NOT_SET], ["cash-back", t("Cash back")], ["travel", t("Travel")], ["airline", t("Airline")], ["cruise", t("Cruise")],
          ["low-interest", t("Low interest rate")], ["student", t("Student")], ["building-credit", t("Building credit")], ["no-preference", t("No preference")],
        ],
      },
      { key: "balanceTransfer", label: t("Want a balance transfer?"), wide: true, options: MAYBE_YES_NO },
      { key: "loanAmount", label: t("Loan amount ($)"), type: "number" },
      {
        key: "loanPurpose",
        label: t("Loan purpose"),
        options: [
          ["", NOT_SET], ["debt-consolidation", t("Debt consolidation")], ["credit-card-refinancing", t("Credit card refinancing")],
          ["home-improvement", t("Home improvement")], ["major-purchase", t("Major purchase")], ["car", t("Car")], ["medical", t("Medical")],
          ["business", t("Business")], ["moving", t("Moving")], ["vacation", t("Vacation")], ["wedding", t("Wedding")], ["other", t("Other")],
        ],
      },
      {
        key: "vehicle",
        label: t("Vehicle"),
        wide: true,
        options: [["", NOT_SET], ["paid-off", t("Own it, paid off")], ["loan", t("Have an auto loan")], ["leasing", t("Leasing")], ["none", t("No vehicle")]],
      },
      { key: "securityQuestion", label: t("Account security question to pick"), placeholder: t("A few words, e.g. first pet"), wide: true },
      { key: "securityAnswer", label: t("Its answer"), type: "password", wide: true, autocomplete: "off" },
    ],
  },
  {
    title: t("Quotes: Driver (optional: insurance quote sites ask these)"),
    fields: [
      { key: "driversLicenseNumber", label: t("Driver's license number"), type: "password", wide: true, autocomplete: "off" },
      { key: "driversLicenseState", label: t("License state"), placeholder: t("e.g. NV") },
      { key: "driversLicenseIssued", label: t("License issued"), type: "date" },
      { key: "driversLicenseExpires", label: t("License expires"), type: "date" },
      {
        key: "maritalStatus",
        label: t("Marital status"),
        options: [["", NOT_SET], ["single", t("Single")], ["married", t("Married")], ["divorced", t("Divorced")], ["widowed", t("Widowed")], ["domestic-partner", t("Domestic partner")]],
      },
      { key: "currentlyInsured", label: t("Auto insurance now?"), options: MAYBE_YES_NO },
    ],
  },
  {
    title: t("Quotes: Vehicle"),
    fields: [
      { key: "vehicleYear", label: t("Year"), type: "number" },
      { key: "vehicleMake", label: t("Make"), placeholder: t("e.g. Toyota") },
      { key: "vehicleModel", label: t("Model"), placeholder: t("e.g. Camry") },
      { key: "vehicleVin", label: t("VIN (optional)") },
      { key: "vehicleAnnualMiles", label: t("Miles a year"), type: "number" },
      { key: "vehicleUse", label: t("Mostly used for"), options: [["", NOT_SET], ["commute", t("Commuting")], ["pleasure", t("Pleasure")], ["business", t("Business")]] },
    ],
  },
  {
    title: t("Quotes: Pet"),
    fields: [
      { key: "petName", label: t("Pet's name") },
      { key: "petSpecies", label: t("Dog or cat"), options: [["", NOT_SET], ["dog", t("Dog")], ["cat", t("Cat")]] },
      { key: "petBreed", label: t("Breed"), placeholder: t("e.g. Beagle") },
      { key: "petAge", label: t("Age (years)"), type: "number" },
      { key: "petSex", label: t("Sex"), options: [["", NOT_SET], ["male", t("Male")], ["female", t("Female")]] },
      { key: "petNeutered", label: t("Spayed or neutered?"), options: MAYBE_YES_NO },
      { key: "petSize", label: t("Size"), options: [["", NOT_SET], ["small", t("Small")], ["medium", t("Medium")], ["large", t("Large")]] },
      { key: "petConditions", label: t("Pre-existing conditions?"), options: MAYBE_YES_NO },
    ],
  },
  {
    title: t("Quotes: Home"),
    fields: [
      {
        key: "homeType",
        label: t("Home type"),
        options: [["", NOT_SET], ["house", t("House")], ["townhouse", t("Townhouse")], ["condo", t("Condo")], ["apartment", t("Apartment")], ["mobile", t("Mobile home")]],
      },
      { key: "homeYearBuilt", label: t("Year built"), type: "number" },
      { key: "homeSquareFeet", label: t("Square feet"), type: "number" },
    ],
  },
  {
    title: t("Quotes: Health"),
    fields: [
      { key: "heightFeet", label: t("Height (feet)"), type: "number" },
      { key: "heightInches", label: t("Height (inches)"), type: "number" },
      { key: "weightPounds", label: t("Weight (pounds)"), type: "number" },
      { key: "tobaccoUse", label: t("Tobacco or nicotine?"), options: MAYBE_YES_NO },
      { key: "healthConditions", label: t("Any medical conditions?"), options: MAYBE_YES_NO },
    ],
  },
  {
    title: t("Permissions"),
    fields: [
      { key: "agreeToTerms", label: t("Tick required terms and soft-pull credit check authorizations for me"), wide: true, options: MAYBE_YES_NO },
      { key: "contactConsent", label: t("Agree to calls and texts where a form asks"), wide: true, options: MAYBE_YES_NO },
    ],
  },
];

const SECRET_KEYS = ["ssn", "accountPassword", "accountPasswordNoSpecial", "accountPasswordLong", "accountPasswordLongSpecial", "securityAnswer", "driversLicenseNumber"] as const;

const PERIODS: Array<[IncomePeriod, string]> = [["monthly", t("Monthly")], ["annual", t("Annual")]];
const dollars = (n: number) => formatMoney(Math.round(n) * 100, true);
/** A yearly amount as shown for a period: a month's to the cent, so saving it again keeps the year. */
const shownFor = (annual: number, period: IncomePeriod) => String(period === "monthly" ? Math.round((annual / 12) * 100) / 100 : annual);

/**
 * A yearly income with a Monthly / Annual choice: the box takes the amount for the chosen period,
 * with the other period's under it, and is saved yearly (incomeInput).
 */
function renderIncome(spec: FieldSpec & { period: NonNullable<FieldSpec["period"]> }): HTMLElement {
  const annual = profile?.[spec.key as "annualIncome" | "netAnnualIncome"] ?? null;
  let period: IncomePeriod = profile?.[spec.period] ?? "annual";
  const input = h("input", { name: spec.key, type: "number", min: "0", step: "0.01", value: annual === null ? "" : shownFor(annual, period), autocomplete: "off" });
  input.dataset.saved = annual === null ? "" : String(annual);
  input.dataset.shown = input.value;
  const hint = h("small", { className: "field-hint" });
  const update = () => {
    const value = Number(input.value);
    hint.textContent = input.value === "" || !Number.isFinite(value) ? (period === "monthly" ? t("A month's amount") : t("A year's amount"))
      : period === "monthly" ? t("= {amount} a year", { amount: dollars(value * 12) }) : t("= {amount} a month", { amount: dollars(value / 12) });
  };
  const choices = PERIODS.map(([value, text]) => {
    const radio = h("input", { type: "radio", name: spec.period, value, checked: value === period });
    radio.addEventListener("change", () => {
      // The same amount, shown for the other period.
      const typed = Number(input.value);
      if (input.value !== "" && Number.isFinite(typed)) {
        const year = input.value === input.dataset.shown && input.dataset.saved ? Number(input.dataset.saved) : period === "monthly" ? typed * 12 : typed;
        input.value = shownFor(Math.round(year), value);
        input.dataset.saved = String(Math.round(year));
        input.dataset.shown = input.value;
      }
      period = value;
      update();
    });
    return h("label", { className: "choice-option" }, radio, h("span", { textContent: text }));
  });
  input.addEventListener("input", update);
  update();
  return h(
    "div",
    { className: "field wide income" },
    h("label", { className: "income-label", textContent: spec.label, htmlFor: `income-${spec.key}` }),
    h("div", { className: "income-row" }, Object.assign(input, { id: `income-${spec.key}` }), h("div", { className: "choices", role: "radiogroup", ariaLabel: t("{field}: period", { field: spec.label }) }, ...choices)),
    hint,
  );
}

/** A yearly income from its box and period: the saved one where the box still shows it. */
function incomeInput(form: HTMLFormElement, key: "annualIncome" | "netAnnualIncome", period: IncomePeriod): number | null {
  const input = form.elements.namedItem(key) as HTMLInputElement;
  if (input.value === "") return null;
  if (input.value === input.dataset.shown && input.dataset.saved) return Number(input.dataset.saved);
  return Math.round(period === "monthly" ? Number(input.value) * 12 : Number(input.value));
}

/** A Show / Hide button's words, by the box it shows. */
const REVEAL_NAMES: Record<Revealable, { show: string; hide: string }> = {
  ssn: { show: mark("Show SSN"), hide: mark("Hide SSN") },
  accountPassword: { show: mark("Show password"), hide: mark("Hide password") },
  accountPasswordNoSpecial: { show: mark("Show password without special characters"), hide: mark("Hide password without special characters") },
  accountPasswordLong: { show: mark("Show long password"), hide: mark("Hide long password") },
  accountPasswordLongSpecial: { show: mark("Show long password with a special character"), hide: mark("Hide long password with a special character") },
};

const EYE = "M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12Zm11 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z";
const EYE_OFF = "M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c7 0 11 7 11 7a18 18 0 0 1-3.2 4M6.6 6.6C3.2 8.6 1 12 1 12s4 7 11 7c1.8 0 3.4-.5 4.8-1.2M9.9 9.9a3 3 0 0 0 4.2 4.2";
/** The Hide of every SSN or password box shown, run when the editor closes or saves and when the window loses focus. */
const shownSecrets = new Set<() => void>();
const hideSecrets = () => [...shownSecrets].forEach((hide) => hide());
window.addEventListener("blur", hideSecrets);

/**
 * A Show / Hide button for an SSN or password box. Show reveals what is typed, or else the saved
 * value, fetched then and dropped again on Hide; either way it hides again after 30 seconds.
 */
function withReveal(input: HTMLInputElement, key: Revealable): HTMLElement {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  icon.append(path);
  const button = h("button", { type: "button", className: "reveal" }, icon);
  let fetched: string | null = null;
  let timer: number | undefined;
  const show = (shown: boolean) => {
    input.type = shown ? "text" : "password";
    path.setAttribute("d", shown ? EYE_OFF : EYE);
    button.ariaLabel = button.title = shown ? tr(REVEAL_NAMES[key].hide) : tr(REVEAL_NAMES[key].show);
    button.ariaPressed = String(shown);
  };
  const hide = () => {
    window.clearTimeout(timer);
    shownSecrets.delete(hide);
    // The saved value goes again unless it was changed; an empty box keeps the saved one.
    if (fetched !== null && input.value === fetched) input.value = "";
    fetched = null;
    show(false);
  };
  button.addEventListener("click", async () => {
    if (input.type === "text") return hide();
    if (!input.value) {
      const saved = await api.revealSecret(key);
      if (saved) input.value = fetched = saved;
    }
    show(true);
    shownSecrets.add(hide);
    timer = window.setTimeout(hide, 30_000);
  });
  show(false);
  return h("div", { className: "secret-row" }, input, button);
}

function renderControl(spec: FieldSpec, current: string): HTMLElement {
  if (spec.period) return renderIncome({ ...spec, period: spec.period });
  if (spec.radios) {
    return h(
      "fieldset",
      { className: "field wide choice" },
      h("legend", { textContent: spec.label }),
      h(
        "div",
        { className: "choices" },
        ...spec.radios.map(([value, text]) =>
          h("label", { className: "choice-option" }, h("input", { type: "radio", name: spec.key, value, checked: value === current }), h("span", { textContent: text })),
        ),
      ),
    );
  }
  const control = spec.options
    ? h("select", { name: spec.key }, ...spec.options.map(([value, text]) => h("option", { value, textContent: text, selected: value === current })))
    : h("input", {
        name: spec.key,
        type: spec.type ?? "text",
        value: current,
        placeholder:
          spec.key === "ssn" && profile?.ssnLast4 ? t("Ends in {last4}", { last4: profile.ssnLast4 })
          : spec.key === "accountPassword" && profile?.hasAccountPassword ? t("Saved")
          : spec.key === "accountPasswordNoSpecial" && profile?.hasAccountPasswordNoSpecial ? t("Saved")
          : spec.key === "accountPasswordLong" && profile?.hasAccountPasswordLong ? t("Saved")
          : spec.key === "accountPasswordLongSpecial" && profile?.hasAccountPasswordLongSpecial ? t("Saved")
          : spec.key === "securityAnswer" && profile?.hasSecurityAnswer ? t("Saved")
          : spec.key === "driversLicenseNumber" && profile?.hasDriversLicenseNumber ? t("Saved")
          : spec.placeholder ?? "",
        autocomplete: spec.autocomplete ?? "off",
      });
  const hint = spec.hint ? [h("small", { className: "field-hint", textContent: spec.hint })] : [];
  const revealable = (REVEALABLE as readonly string[]).includes(spec.key);
  return h(
    "label",
    { className: spec.wide ? "field wide" : "field" },
    h("span", { textContent: spec.label }),
    revealable ? withReveal(control as HTMLInputElement, spec.key as Revealable) : control,
    ...hint,
  );
}

let profile: ProfileView | null = null;
/** Why the saved profile couldn't be read, while it can't (its file is damaged): the card says so in place of the summary. */
let profileError = "";
/** The switcher over the summary; made once the profiles are known (init). */
let switcher: ProfileSwitcher | null = null;
/** The Profile check under the summary and in the YOLO confirmation (profileCheck.ts); made with the switcher. */
let profileCheck: ProfileCheckUi | null = null;

function renderSummary(): void {
  profileCheck?.refresh();
  const summary = $("profile-summary");
  const badge = $("profile-questions") as HTMLButtonElement;
  const open = profile?.siteQuestions.filter((q) => !q.answer).length ?? 0;
  badge.hidden = !open;
  badge.textContent = tn(open, "{n} site question", "{n} site questions");
  badge.title = tn(open, "A site asked a question your profile can't answer. Answer it once and later runs fill it in.", "Sites asked {n} questions your profile can't answer. Answer them once and later runs fill them in.");
  if (!profile) {
    summary.replaceChildren(profileError
      ? h("p", { className: "form-error profile-error", role: "alert", textContent: localize(profileError) })
      : h("p", { className: "empty-profile", textContent: t("Nothing saved in this profile yet. Add your details to start.") }));
    $("profile-edit").textContent = profileError ? t("Edit") : t("Add");
    return;
  }
  summary.replaceChildren(
    h("p", { className: "name", textContent: `${profile.firstName} ${profile.lastName}` }),
    h("p", { className: "meta", textContent: `${profile.city}, ${profile.state} · ${profile.ssnLast4 ? t("SSN ending {last4}", { last4: profile.ssnLast4 }) : t("No SSN saved")}` }),
  );
  $("profile-edit").textContent = t("Edit");
}

function openForm(scrollTo?: "site-questions"): void {
  const form = $("profile-form") as HTMLFormElement;
  // The editor runs to a dozen sections: a menu goes straight to one.
  const sectionId = (i: number) => `form-section-${i}`;
  const jump = h("select", { className: "facet form-jump", ariaLabel: t("Go to a section") },
    h("option", { value: "", textContent: t("Go to a section") }),
    ...SECTIONS.map(({ title }, i) => h("option", { value: sectionId(i), textContent: title.replace(/ ?[(（].*[)）]$/, "") })),
    h("option", { value: "site-questions", textContent: t("Site questions") }));
  jump.addEventListener("change", () => {
    document.getElementById(jump.value)?.scrollIntoView({ block: "start", behavior: "smooth" });
    jump.value = "";
  });
  const controls = SECTIONS.flatMap(({ title, fields }, i) => [
    h("h3", { className: "form-section", id: sectionId(i), textContent: title }),
    ...fields.map((spec) => renderControl(spec, (SECRET_KEYS as readonly string[]).includes(spec.key) || !profile ? "" : String(profile[spec.key as keyof ProfileView] ?? ""))),
  ]);
  const saved = renderSavedAnswers(profile?.savedAnswers ?? []);
  const asked = renderSiteQuestions(profile?.siteQuestions ?? []);
  // Answers the other profiles here gave, offered once they are read: never filled in untaken.
  if (profile?.siteQuestions.some((q) => !q.answer)) void api.otherSiteAnswers().then(asked.offer, () => undefined);
  const error = h("div", { className: "form-error", hidden: true });
  const cancel = h("button", { className: "secondary", type: "button", textContent: t("Cancel") });
  // Add only for a profile with nothing saved yet; one saved, even one that can't be read, is edited.
  const existing = !!profile || !!profileError;
  const save = h("button", { className: "primary", type: "submit", textContent: existing ? t("Save changes") : t("Add profile") });
  // A blank profile past the people the plan covers couldn't be saved: Add profile waits, saying
  // so. The account's people (every computer's) count, and this computer's profiles with details.
  const full = h("p", { className: "field-hint form-limit", id: "profile-form-limit", hidden: true });
  renderFormLimit = () => {
    const over = !existing && atProfileLimit(profileLimit, profileList.saved.filter((id) => id !== profileList.active).length);
    full.hidden = !over;
    full.textContent = over ? profileLimitNote(profileLimit) : "";
    save.disabled = over;
    if (over) save.setAttribute("aria-describedby", full.id);
    else save.removeAttribute("aria-describedby");
  };
  renderFormLimit();
  // A blank profile's first details take one of the people: the limit is asked for again, in case the owner changed it.
  if (!existing) void api.refreshProfileLimit().catch(() => undefined);
  cancel.addEventListener("click", closeForm);
  form.replaceChildren(jump, ...controls, ...asked.nodes, ...saved.nodes, error, full, h("div", { className: "form-actions" }, cancel, save));
  form.onsubmit = async (event) => {
    event.preventDefault();
    // Shown saved values go before reading the form: an empty box keeps the saved one.
    hideSecrets();
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const input = {
      ...data,
      // Saved yearly, however entered.
      annualIncome: incomeInput(form, "annualIncome", data.incomePeriod as IncomePeriod) ?? NaN,
      netAnnualIncome: incomeInput(form, "netAnnualIncome", data.netIncomePeriod as IncomePeriod),
      monthlyHousingPayment: Number(data.monthlyHousingPayment),
      loanAmount: data.loanAmount ? Number(data.loanAmount) : null,
      monthlyExpenses: data.monthlyExpenses ? Number(data.monthlyExpenses) : null,
      savedAnswers: saved.current(),
      siteAnswers: asked.current(),
    } as unknown as ProfileInput;
    save.disabled = true;
    try {
      profile = await api.saveProfile(input);
      profileError = "";
      closeForm();
      // A profile saved for the first time now counts toward the plan's people.
      if (!existing) void api.getProfiles().then((view) => {
        profileList = view;
        switcher?.update(view);
      }, () => undefined);
      // A changed email has its own ledger.
      void loadLedger();
    } catch (err) {
      showFormError(error, ipcMessage(err));
    } finally {
      save.disabled = false;
      renderFormLimit?.();
    }
  };
  form.hidden = false;
  // The switcher hides while the editor is open: the heading says whose profile it is.
  const editing = profileList.profiles.find((p) => p.id === profileList.active);
  const title = existing ? t("Edit profile") : t("Add profile");
  $("profile-title").textContent = profileList.profiles.length > 1 && editing ? `${title} · ${editing.name}` : title;
  switcher?.setEditing(true);
  api.setEditing(true);
  $("profile-summary").hidden = true;
  $("profile-edit").hidden = true;
  $("profile-questions").hidden = true;
  if (scrollTo) asked.nodes[0]?.scrollIntoView({ block: "start" });
}

/**
 * Site questions: what sites asked that nothing above answers, by site, unanswered sites first,
 * each with a dropdown of the site's options or a box to type in, and Remove. Saved with the
 * profile as answers to apply (SiteAnswerInput), so questions a run adds meanwhile stay. `offer`
 * adds, to each unanswered one another profile here answered (OfferedAnswer), "Use the answer from
 * <profile>", and above them "Use all N answers from <profile>": each fills the box in, to save.
 */
function renderSiteQuestions(entries: SiteQuestionEntry[]): { nodes: HTMLElement[]; current: () => SiteAnswerInput[]; offer: (offers: OfferedAnswer[]) => void } {
  const inputs: Array<{ entry: SiteQuestionEntry; read: () => string; removed: () => boolean; row: HTMLElement; take: (offer: OfferedAnswer) => void }> = [];
  const open = entries.filter((e) => !e.answer).length;
  const bySite = new Map<string, SiteQuestionEntry[]>();
  for (const entry of entries) bySite.set(entry.site, [...(bySite.get(entry.site) ?? []), entry]);
  // Sites with questions to answer first, the one a run asked last at the top, then by name.
  const latest = (group: SiteQuestionEntry[]) => group.reduce((at, e) => (e.at && e.at > at ? e.at : at), "");
  const groups = [...bySite.values()].sort((a, b) =>
    Number(b.some((e) => !e.answer)) - Number(a.some((e) => !e.answer)) || latest(b).localeCompare(latest(a)) || a[0]!.siteName.localeCompare(b[0]!.siteName));
  const item = (entry: SiteQuestionEntry): HTMLElement => {
    const options = entry.control === "choice" && entry.options.length ? [...entry.options, ...(entry.answer && !entry.options.includes(entry.answer) ? [entry.answer] : [])] : null;
    const control = options
      ? h("select", {}, h("option", { value: "", textContent: t("Not answered"), selected: !entry.answer }), ...options.map((o) => h("option", { value: o, textContent: o, selected: o === entry.answer })))
      : h("input", { type: "text", value: entry.answer, placeholder: entry.control === "choice" ? t("As the site lists it") : t("Not answered"), autocomplete: "off" });
    const remove = h("button", { className: "link danger", type: "button", textContent: t("Remove"), title: t("Forget this question: a run that meets it again asks you, and lists it here again") });
    const row = h(
      "li",
      { className: entry.answer ? "site-question" : "site-question open" },
      h("label", { className: "field" }, h("span", { textContent: entry.question }), control),
      remove,
      ...(entry.rejected ? [h("p", { className: "site-question-rejected", textContent: t("Your last answer didn't work on the site: {said}", { said: entry.rejected }) })] : []),
      ...(entry.note ? [h("small", { className: "field-hint", textContent: localize(entry.note) })] : []),
    );
    let removed = false;
    remove.addEventListener("click", () => {
      removed = true;
      row.remove();
    });
    // Another profile's answer, taken: in the box, or the list's option (added where it isn't one).
    const take = (offer: OfferedAnswer) => {
      if (control instanceof HTMLSelectElement && ![...control.options].some((o) => o.value === offer.answer)) control.append(h("option", { value: offer.answer, textContent: offer.answer }));
      (control as HTMLInputElement | HTMLSelectElement).value = offer.answer;
      row.classList.remove("open");
      row.querySelector(".site-question-offer")?.remove();
    };
    inputs.push({ entry, read: () => (control as HTMLInputElement | HTMLSelectElement).value.trim(), removed: () => removed, row, take });
    return row;
  };
  const list = groups.length
    ? groups.map((group) => h("section", { className: "site-question-site" }, h("h4", { textContent: group[0]!.siteName }), h("ul", { className: "site-questions" }, ...group.map(item))))
    : [h("p", { className: "saved-empty", textContent: t("None yet. When a site asks something your profile can't answer, it's listed here for you to answer once.") })];
  const head = h("h3", { className: "form-section", id: "site-questions" }, t("Site questions"), ...(open ? [h("span", { className: "tab-count", textContent: tn(open, "{n} to answer", "{n} to answer") })] : []));
  const intro = h("p", { className: "field-hint site-questions-intro", textContent: t("Questions sites asked that nothing above answers. Answer one here and later runs on that site fill it in.") });
  const useAll = h("div", { className: "site-question-use-all", hidden: true });
  const offer = (offers: OfferedAnswer[]) => {
    const pending = (from?: string) => offers.flatMap((o) => {
      const input = inputs.find((i) => !i.removed() && i.entry.site === o.site && i.entry.question === o.question && !i.read() && (!from || o.from === from));
      return input ? [{ o, input }] : [];
    });
    for (const { o, input } of pending()) {
      const use = h("button", { className: "link site-question-offer", type: "button", textContent: t("Use the answer from {profile}", { profile: o.from }), title: t("Fills in \"{answer}\", {profile}'s answer to this question; saved with Save changes", { answer: o.answer, profile: o.from }) });
      use.addEventListener("click", () => {
        input.take(o);
        renderUseAll();
      });
      input.row.querySelector(".field")?.after(use);
    }
    const renderUseAll = () => {
      const from = [...new Set(pending().map(({ o }) => o.from))];
      useAll.replaceChildren(...from.flatMap((name) => {
        const left = pending(name);
        if (left.length < 2) return [];
        const all = h("button", { className: "secondary", type: "button", textContent: tn(left.length, "Use all {n} answers from {profile}", "Use all {n} answers from {profile}", { profile: name }), title: t("Fills in {profile}'s answers to these questions; saved with Save changes", { profile: name }) });
        all.addEventListener("click", () => {
          for (const { o, input } of pending(name)) input.take(o);
          renderUseAll();
        });
        return [all];
      }));
      useAll.hidden = !useAll.childElementCount;
    };
    renderUseAll();
  };
  return {
    offer,
    nodes: [head, intro, useAll, h("div", { className: "site-question-sites" }, ...list)],
    current: () =>
      inputs.flatMap(({ entry, read, removed }) =>
        removed() ? [{ site: entry.site, question: entry.question, answer: "", remove: true }] : read() !== entry.answer ? [{ site: entry.site, question: entry.question, answer: read() }] : []),
  };
}

/** The answers saved from sites, each removable (the site then asks again). */
function renderSavedAnswers(answers: SavedAnswer[]): { nodes: HTMLElement[]; current: () => SavedAnswer[] } {
  let kept = [...answers];
  const list = h("ul", { className: "saved-answers" });
  const render = () => {
    list.replaceChildren(
      ...(kept.length
        ? kept.map((answer) => {
            const remove = h("button", { className: "link danger", type: "button", textContent: t("Remove") });
            remove.addEventListener("click", () => {
              kept = kept.filter((a) => a !== answer);
              render();
            });
            const question = answer.question.charAt(0).toUpperCase() + answer.question.slice(1);
            return h("li", {}, h("span", { className: "saved-question", textContent: question }), h("span", { className: "saved-answer", textContent: answer.answer }), remove);
          })
        : [h("li", { className: "saved-empty", textContent: t("None yet. When you answer a site's question that your profile has no field for, your answer is saved here and used next time.") })]),
    );
  };
  render();
  return { nodes: [h("h3", { className: "form-section", textContent: t("Answers saved from sites") }), list], current: () => kept };
}

function closeForm(): void {
  hideSecrets();
  renderFormLimit = null;
  ($("profile-form") as HTMLFormElement).hidden = true;
  $("profile-title").textContent = t("Profile");
  switcher?.setEditing(false);
  api.setEditing(false);
  $("profile-summary").hidden = false;
  $("profile-edit").hidden = false;
  renderSummary();
  renderSites();
}

function showFormError(container: HTMLElement, message: string): void {
  const prefix = "Profile not saved: ";
  if (message.startsWith(prefix)) {
    const problems = message.slice(prefix.length).split("; ").map((p) => {
      const said = localize(p);
      return said.charAt(0).toUpperCase() + said.slice(1);
    });
    container.replaceChildren(h("strong", { textContent: t("Fix these to save:") }), h("ul", {}, ...problems.map((p) => h("li", { textContent: p }))));
  } else {
    container.replaceChildren(localize(message));
  }
  container.hidden = false;
}

/** Strips Electron's "Error invoking remote method 'x': Error: " prefix: the main process's message, in English. */
function ipcMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

/** The main process's message, in the app's language. */
function cleanIpcError(err: unknown): string {
  return localize(ipcMessage(err));
}

// Sites and runs

let sites: SiteInfo[] = [];
/** Where the sites come from, and why there are none where there are none: a customer build's catalog not loaded yet, or not to be had. */
let sitesSource: SitesView = { source: "bundled", state: "ready", message: null };
/** Each site's live run state, as main last sent it. */
const states = new Map<string, RunState>();
/** Each site's last status message this session, as main last sent it. */
const messages = new Map<string, string>();
/** Each site's last outcome for the profile's email, from main's ledger. */
let records = new Map<string, SiteRecord>();
/** The section the list shows: its tab's. */
let section: SiteSection = "prequal";

async function loadLedger(): Promise<void> {
  records = new Map(Object.entries(await api.siteLedger()));
  renderSites();
}

/** Why a site waits in the YOLO run going on, for its platform to make accounts or send codes again (YoloSite.deferred); undefined where it doesn't. */
function platformWait(id: string): string | undefined {
  for (const run of [...Object.values(yoloRuns), ...(pass ? [pass] : [])]) {
    const entry = isGoing(run) ? run.sites.find((s) => s.id === id) : undefined;
    const deferred = entry && deferredOf(entry);
    if (deferred) return deferred.reason;
  }
  return undefined;
}

/** A site's pill: its run going on, or else its last outcome, which survives a restart. */
function siteState(site: SiteInfo): { state: RunState; className: string; label: string; title: string; at?: string } {
  const { id } = site;
  // Set aside in the run going on, for its platform: waiting, not under Needs you, though its last run's status said so.
  const waits = platformWait(id);
  if (waits) return { state: "idle", className: "idle", label: t("Waiting"), title: localize(waits) };
  const live = states.get(id);
  const record = live === "running" || live === "needs-user" ? undefined : records.get(id);
  // A prequalification can't get far without the SSN, so while the profile has none it says so.
  if (site.ssn && profile && !profile.ssnLast4 && (!live || live === "idle") && (!record || (!record.done && !record.account && record.skipped === undefined))) {
    return { state: record?.state ?? "idle", className: "parked", label: t("Needs SSN"), title: t("This site needs your SSN; add it in your profile."), ...(record ? { at: record.at } : {}) };
  }
  if (!record) {
    const state = live ?? "idle";
    return { state, className: state, label: STATE_LABELS[state], title: "" };
  }
  // Left out for this profile: so the row says, whatever its last run did.
  if (record.skipped !== undefined && !record.account) return { state: record.state, className: "skipped", label: t("Skipped"), title: t("Skipped for this profile: {reason}", { reason: localize(record.skipped) }), at: record.at };
  // Marked done by the user from Needs you: so it says, with what its last run left it needing.
  if (record.markedDone) return { state: record.state, className: "submitted", label: t("Marked done"), title: t("Marked done by you {when}. Its last run, {at}: {reason}", { when: timeOf(record.markedDone), at: timeOf(record.at), reason: localize(record.reason) }), at: record.at };
  const hasAccount = record.account === "existing" && record.state === "stopped";
  // A form filled this session may still be in the panel; one from before is just done.
  const filled = record.state === "ready-to-submit" && record.done && live !== "ready-to-submit";
  // As Needs you lists it, however the run ended.
  const needed = !!needsYou(record);
  return {
    state: record.state,
    className: hasAccount || filled ? "submitted" : needed ? "parked" : record.state,
    // A hard-pull application a YOLO run filled is under Needs you, ready for the user to submit.
    label: hasAccount ? t("Account exists") : filled ? t("Done") : needed ? STATE_LABELS[record.state === "ready-to-submit" ? "ready-to-submit" : "parked"]
      : record.account === "created" ? t("Account made") : record.prequal ? tr(PREQUAL_RESULTS[record.prequal.result]) : STATE_LABELS[record.state],
    title: t("Last run {at}: {reason}", { at: timeOf(record.at), reason: localize(record.reason) }),
    at: record.at,
  };
}

/**
 * Where a site stands, for the filter chips and the overview. A site's run going on leaves it
 * where its last run did, so its row stays put; "other" is a run stopped part way.
 */
type Standing = "not-run" | "needs" | "failed" | "done" | "skipped" | "other";
type Chip = "all" | Exclude<Standing, "other">;

const CHIPS: Array<[Chip, string]> = [["all", t("All")], ["not-run", t("Not run")], ["needs", t("Needs you")], ["failed", t("Failed")], ["done", t("Done")], ["skipped", t("Skipped")]];
let chip: Chip = "all";

const LIVE_STANDING: Partial<Record<RunState, Standing>> = { parked: "needs", failed: "failed", "ready-to-submit": "done", results: "done", submitted: "done" };

function standingOf(id: string): Standing {
  const live = states.get(id);
  if (live === "needs-user") return "needs";
  const record = records.get(id);
  if (!record) return (live && LIVE_STANDING[live]) || (!live || live === "idle" || live === "running" ? "not-run" : "other");
  if (record.account) return "done";
  if (record.skipped !== undefined) return "skipped";
  if (record.done) return "done";
  if (needsYou(record)) return "needs";
  return record.state === "failed" ? "failed" : "other";
}

/** How many of these sites stand where. */
function standings(list: SiteInfo[]): Record<Standing, number> {
  const counts: Record<Standing, number> = { "not-run": 0, needs: 0, failed: 0, done: 0, skipped: 0, other: 0 };
  for (const site of list) counts[standingOf(site.id)]++;
  return counts;
}

/** A name's lead brand, and its other brands or a note, for a second line: "MyDisney" and "Disney Cruise Line, Disneyland, ...". */
function nameParts(name: string): [string, string] {
  const bracket = /^(.+?) \((.+)\)$/.exec(name);
  if (bracket) return [bracket[1]!, bracket[2]!];
  const comma = name.indexOf(", ");
  return comma > 0 ? [name.slice(0, comma), name.slice(comma + 2)] : [name, ""];
}

/** The Health check card, once made (init). */
let healthCard: HealthCard | null = null;
/** The owner's Admin view, once made (init). */
let adminView: AdminView | null = null;
/** The Offers board, once made (init). */
let offersBoard: OffersBoard | null = null;
/** The Welcome offers list, once made (init). */
let welcomeList: WelcomeList | null = null;
/** Suggesting a site, once made (init): offered while the account may use the app. */
let suggest: ReturnType<typeof initSuggestSite> | null = null;

/** A site runs, or a YOLO run or pass goes on. */
function siteBusy(): boolean {
  return [...states.values()].some((s) => s === "running" || s === "needs-user") || !!goingYolo();
}

function isBusy(): boolean {
  return siteBusy() || !!healthCard?.going();
}

/** Why the Run and YOLO buttons are greyed out, or "" while they aren't. */
function whyNotRun(busy: boolean): string {
  if (!profile) return profileError ? t("Your saved profile can't be read: click Edit and save it to run sites.") : t("Add your profile to run sites.");
  if (healthCard?.going()) return t("A health check is running. Wait for it to end, or stop it.");
  return busy ? t("A site is running. Wait for it to end, or stop it.") : "";
}

/** The data-focus key of a focused element that was rebuilt greyed out (a run started), to get focus back once it isn't. */
let pendingFocus: string | null = null;

/**
 * Renders the dynamic part of the page, keeping keyboard focus where it was: an element rebuilt
 * with the same data-focus key gets it back, so a status update never drops it.
 */
function keepFocus(render: () => void): void {
  const active = document.activeElement as HTMLElement | null;
  const key = active && active !== document.body ? active.dataset.focus : pendingFocus;
  render();
  if (!key || (document.activeElement && document.activeElement !== document.body)) return;
  const again = document.querySelector<HTMLButtonElement>(`[data-focus="${CSS.escape(key)}"]`);
  if (again && !again.disabled) {
    again.focus({ preventScroll: true });
    pendingFocus = null;
  } else {
    pendingFocus = key;
  }
}

// Profiles' progress: which saved profile has an account on which site

/** Every saved profile, as the switcher has them (init). */
let profileList: ProfilesView = { active: "", profiles: [], saved: [] };
/** How many profiles the plan covers, as the main process last knew it: Add profile waits at it. */
let profileLimit: ProfileLimit = NO_PROFILE_LIMIT;
/** The open editor's Add profile, made again as that changes; null while the editor is closed. */
let renderFormLimit: (() => void) | null = null;
/** The other profiles' accounts and sites done, as last read from their ledgers. */
let progress = new Map<string, { accounts: Set<string>; done: Set<string>; skipped: Set<string> }>();

async function loadProgress(): Promise<void> {
  const all = await api.profileProgress();
  progress = new Map(all.map((p) => [p.id, { accounts: new Set(p.accounts), done: new Set(p.done), skipped: new Set(p.skipped) }]));
}

/** The most profiles whose marks a row shows one by one; with more, the profile in use's and a count of the others' (renderMarks). */
const MARKS_EACH = 3;

/**
 * Each profile's short mark for the rows: its initials ("SS", "SSJ" for "Sam Sample Jr"),
 * or else its number in the list where two would read the same.
 */
function profileMarks(): Array<ProfileRef & { mark: string; active: boolean }> {
  const initials = profileList.profiles.map((p) => p.name.split(/\s+/).map((w) => w[0] ?? "").join("").slice(0, 3).toUpperCase() || "?");
  const unique = new Set(initials).size === initials.length;
  return profileList.profiles.map((p, i) => ({ ...p, mark: unique ? initials[i]! : String(i + 1), active: p.id === profileList.active }));
}

/** Where a profile stands on a site: an account, done without one (a prequalification), left out for it, or none of these. */
function progressOn(profileId: string, siteId: string): "account" | "done" | "skipped" | null {
  if (profileId === profileList.active) {
    const record = records.get(siteId);
    const standing = standingOf(siteId);
    return record?.account ? "account" : standing === "done" ? "done" : standing === "skipped" ? "skipped" : null;
  }
  const theirs = progress.get(profileId);
  return theirs?.accounts.has(siteId) ? "account" : theirs?.done.has(siteId) ? "done" : theirs?.skipped.has(siteId) ? "skipped" : null;
}

/** Whether a profile has an account on a site, or is done with it: what the marks tick and the counts count (a site left out isn't). */
function madeOn(profileId: string, siteId: string): boolean {
  const on = progressOn(profileId, siteId);
  return on === "account" || on === "done";
}

// The list's filters: the search box, the chips, the category and the profiles

/** All of them, a group of them ("group:Retail") or one ("dental"). */
type CategoryFilter = "all" | `group:${string}` | Category;
let categoryFilter: CategoryFilter = "all";
/** Any, or the sites a profile has an account on (`has:<id>`) or hasn't (`none:<id>`): done, for prequalifications. */
let accountFilter = "all";
/** The categories folded in the list, by section. */
const folded: Record<SiteSection, Set<Category>> = { prequal: new Set(), hardpull: new Set(), signup: new Set(), simple: new Set(), quote: new Set() };

/** Each site's searchable text: its name, domain and category, lower case. */
const searchText = new Map<string, string>();

/** searchText for the sites there are now, and which of them are new since the last visit. */
function indexSites(): void {
  searchText.clear();
  for (const site of sites) {
    const { name, group } = CATEGORIES[site.category];
    searchText.set(site.id, `${site.name} ${site.domain} ${name} ${group} ${tr(name)} ${tr(group)}`.toLowerCase());
  }
  noteNewSites();
}

/** The sites added since the app's last visit on this computer (seenSites.ts), badged New for this one. */
const newSites = new Set<string>();
/** The New chip: only the new sites. */
let newOnly = false;
/** Sites done are left out of the list until Show finished, except where a chip, search or New asks for them. */
let showFinished = false;

function noteNewSites(): void {
  const before = readSeen(localStorage);
  const { fresh, seen } = newSince(before, sites.map((s) => s.id));
  for (const id of fresh) newSites.add(id);
  if (seen && seen !== before) writeSeen(localStorage, seen);
  for (const id of newSites) if (!searchText.has(id)) newSites.delete(id);
  if (!newSites.size) newOnly = false;
}

function filterText(): string {
  return ($("site-filter") as HTMLInputElement).value.trim().toLowerCase();
}

function inCategory(category: Category, filter: CategoryFilter): boolean {
  return filter === "all" || category === filter || filter === `group:${CATEGORIES[category].group}`;
}

function inAccounts(site: SiteInfo, filter: string): boolean {
  if (filter === "all") return true;
  const [which, id] = filter.split(":") as ["has" | "none", string];
  return madeOn(id, site.id) === (which === "has");
}

/**
 * The current section's sites each filter passes, leaving out `except`: the chips count what the
 * others let through, and so do the category and profile menus.
 */
function passing(except?: "chip" | "category" | "accounts"): SiteInfo[] {
  const text = filterText();
  return sites.filter((s) =>
    inSection(s, section) && (!text || searchText.get(s.id)!.includes(text))
    && (!newOnly || newSites.has(s.id))
    && (except === "chip" || chip === "all" || standingOf(s.id) === chip)
    && (except === "category" || inCategory(s.category, categoryFilter))
    && (except === "accounts" || inAccounts(s, accountFilter)));
}

/**
 * Whether the list leaves its done sites out: by default, while it shows All. The Done chip, a
 * search and New show them, as the user is then looking for them.
 */
function hidingFinished(): boolean {
  return !showFinished && chip === "all" && !filterText() && !newOnly;
}

/** The Show finished toggle, while the list could leave some out: with how many it does. */
function renderFinishedToggle(listed: SiteInfo[]): void {
  const done = listed.filter((s) => standingOf(s.id) === "done").length;
  const row = $("show-finished-row");
  row.hidden = !done || chip !== "all" || !!filterText() || newOnly;
  ($("show-finished") as HTMLInputElement).checked = showFinished;
  $("show-finished-label").textContent = t("Show finished ({count})", { count: done });
  row.title = showFinished ? t("Lists the done sites too") : tn(done, "{n} done site is hidden. Tick to show it.", "{n} done sites are hidden. Tick to show them.");
}

/**
 * The quick filters over the category menu: New (while some sites are), then each group of
 * categories the section has, with how many of its sites the other filters let through. One
 * picked again goes back to all.
 */
function renderQuickChips(list: SiteInfo[]): void {
  const row = $("category-chips");
  const all = sites.filter((s) => inSection(s, section));
  const groups = [...new Set(CATEGORY_ORDER.filter((c) => all.some((s) => s.category === c)).map((c) => CATEGORIES[c].group))];
  const fresh = all.filter((s) => newSites.has(s.id)).length;
  row.hidden = groups.length < 2 && !fresh;
  if (row.hidden) return;
  const filterOf = (group: string): CategoryFilter => {
    const members = CATEGORY_ORDER.filter((c) => CATEGORIES[c].group === group && all.some((s) => s.category === c));
    return members.length === 1 ? members[0]! : `group:${group}`;
  };
  const chips: Array<{ key: string; label: string; count: number; pressed: boolean; title: string; onClick: () => void }> = [];
  if (fresh) {
    chips.push({ key: "new", label: t("New"), count: list.filter((s) => newSites.has(s.id)).length, pressed: newOnly, title: tn(fresh, "The {n} site added since you last opened OneProfile", "The {n} sites added since you last opened OneProfile"), onClick: () => {
      newOnly = !newOnly;
      renderSites();
    } });
  }
  if (groups.length > 1) {
    for (const group of groups) {
      const filter = filterOf(group);
      const pressed = categoryFilter === filter || (categoryFilter !== "all" && !categoryFilter.startsWith("group:") && CATEGORIES[categoryFilter as Category].group === group);
      chips.push({ key: `group:${group}`, label: tr(group), count: list.filter((s) => CATEGORIES[s.category].group === group).length, pressed, title: pressed ? t("Show every category again") : t("Show only the sites in {group}", { group: tr(group) }), onClick: () => {
        categoryFilter = pressed ? "all" : filter;
        renderSites();
      } });
    }
  }
  const signature = JSON.stringify(chips.map(({ onClick: _, ...chip }) => chip));
  if (row.dataset.signature === signature) return;
  row.dataset.signature = signature;
  const focused = (document.activeElement as HTMLElement | null)?.dataset.quick;
  row.replaceChildren(...chips.map((chip) => {
    const button = h("button", { className: `quick-chip${chip.key === "new" ? " new" : ""}`, type: "button", title: chip.title }, h("span", { textContent: chip.label }), h("span", { className: "quick-count", textContent: formatNumber(chip.count) }));
    button.dataset.quick = chip.key;
    button.setAttribute("aria-pressed", String(chip.pressed));
    button.addEventListener("click", chip.onClick);
    return button;
  }));
  if (focused) row.querySelector<HTMLElement>(`[data-quick="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  // The chip picked stays in view, the row scrolled to it.
  const picked = row.querySelector<HTMLElement>('[aria-pressed="true"]:not([data-quick="new"])');
  if (picked && (picked.offsetLeft < row.scrollLeft || picked.offsetLeft + picked.offsetWidth > row.scrollLeft + row.clientWidth)) {
    row.scrollLeft = picked.offsetLeft - (row.clientWidth - picked.offsetWidth) / 2;
  }
  fadeQuickChips();
}

/** The quick filters' row fades at an end with more chips past it, so a cut chip reads as more to scroll to. */
function fadeQuickChips(): void {
  const row = $("category-chips");
  row.classList.toggle("more-before", row.scrollLeft > 1);
  row.classList.toggle("more-after", row.scrollLeft + row.clientWidth < row.scrollWidth - 1);
}

function renderChips(list: SiteInfo[]): void {
  const counts = standings(list);
  for (const [value] of CHIPS) {
    const button = document.querySelector<HTMLButtonElement>(`#chips [data-chip="${value}"]`)!;
    button.setAttribute("aria-pressed", String(value === chip));
    // Ungrouped, as the tabs': 1488, not 1,488, which the row of six has no room for.
    button.querySelector(".chip-count")!.textContent = formatNumber(value === "all" ? list.length : counts[value], { useGrouping: false });
    // Only a profile that left some sites out has the chip.
    if (value === "skipped") button.hidden = !counts.skipped && chip !== "skipped";
  }
  // A language whose names a row of six cuts short: three to a row (test/i18nFit.test.ts). Not the
  // English, which the row is made for: a long count shortens its Needs you, as it always has.
  const row = $("chips");
  row.classList.remove("wrapped");
  if (language() !== "en" && [...row.querySelectorAll<HTMLElement>(".chip-label")].some((label) => label.scrollWidth > label.clientWidth)) row.classList.add("wrapped");
}

/** A select's options, rebuilt only when they change, so a status update never closes it while open. */
function setOptions(select: HTMLSelectElement, options: Array<HTMLOptionElement | HTMLOptGroupElement>, value: string): void {
  const signature = options.map((o) => o.outerHTML).join("");
  if (select.dataset.signature !== signature) {
    select.replaceChildren(...options);
    select.dataset.signature = signature;
  }
  select.value = value;
}

/** The category menu: every category the section has, by group, with how many sites each. */
function renderCategoryMenu(list: SiteInfo[]): void {
  const select = $("site-category") as HTMLSelectElement;
  const all = sites.filter((s) => inSection(s, section));
  const present = CATEGORY_ORDER.filter((c) => c === categoryFilter || all.some((s) => s.category === c));
  // One category in the section (the prequalifications' finance): nothing to choose from.
  select.hidden = present.length < 2;
  if (!present.some((c) => inCategory(c, categoryFilter))) categoryFilter = "all";
  const count = (filter: CategoryFilter) => list.filter((s) => inCategory(s.category, filter)).length;
  const option = (value: CategoryFilter, text: string) => h("option", { value, textContent: t("{name} ({count})", { name: text, count: count(value) }) });
  const options: Array<HTMLOptionElement | HTMLOptGroupElement> = [option("all", t("All categories"))];
  for (const group of [...new Set(present.map((c) => CATEGORIES[c].group))]) {
    const members = present.filter((c) => CATEGORIES[c].group === group);
    if (members.length === 1) options.push(option(members[0]!, tr(CATEGORIES[members[0]!].name)));
    else options.push(h("optgroup", { label: tr(group) }, option(`group:${group}`, t("All {group}", { group: tr(group) })), ...members.map((c) => option(c, tr(CATEGORIES[c].name)))));
  }
  setOptions(select, options, categoryFilter);
  select.title = t("Show the sites of one category");
}

/** The profiles menu, with more than one profile: the sites each has an account on, or hasn't. */
function renderAccountsMenu(list: SiteInfo[]): void {
  const select = $("site-accounts") as HTMLSelectElement;
  const marks = profileMarks();
  select.hidden = marks.length < 2;
  renderLegend(marks);
  if (select.hidden) return;
  if (accountFilter !== "all" && !marks.some((p) => accountFilter.endsWith(`:${p.id}`))) accountFilter = "all";
  const signup = sectionKind(section) === "signup";
  const count = (filter: string) => list.filter((s) => inAccounts(s, filter)).length;
  setOptions(select, [
    h("option", { value: "all", textContent: t("Every profile") }),
    ...marks.map((p) => h("optgroup", { label: p.active ? t("{profile} (in use)", { profile: p.name }) : p.name },
      // Each names its profile: closed, the menu shows only the option.
      h("option", { value: `has:${p.id}`, textContent: signup ? t("{profile}: has an account ({count})", { profile: p.name, count: count(`has:${p.id}`) }) : t("{profile}: done ({count})", { profile: p.name, count: count(`has:${p.id}`) }) }),
      h("option", { value: `none:${p.id}`, textContent: signup ? t("{profile}: no account ({count})", { profile: p.name, count: count(`none:${p.id}`) }) : t("{profile}: not done ({count})", { profile: p.name, count: count(`none:${p.id}`) }) }))),
  ], accountFilter);
  select.title = signup ? t("Show the sites a profile has an account on, or hasn't") : t("Show the sites a profile is done with, or isn't");
}

/** What the rows' marks stand for: each profile's initials, and the tick of an account. */
function renderLegend(marks: ReturnType<typeof profileMarks>): void {
  const legend = $("site-legend");
  legend.hidden = marks.length < 2;
  // With more than MARKS_EACH, the rows mark the profile in use and count the others (renderMarks).
  const each = marks.length > MARKS_EACH ? marks.filter((p) => p.active) : marks;
  const others = marks.length - each.length;
  // The struck-through mark is explained only where a profile the rows mark left a site out.
  const anySkipped = !legend.hidden && sites.some((s) => inSection(s, section) && each.some((p) => progressOn(p.id, s.id) === "skipped"));
  const signature = JSON.stringify([sectionKind(section), marks, anySkipped]);
  if (legend.hidden || legend.dataset.signature === signature) return;
  legend.dataset.signature = signature;
  legend.replaceChildren(
    ...each.map((p) => h("span", {}, h("span", { className: "mark", textContent: p.mark }), p.active ? t("{profile} (in use)", { profile: p.name }) : p.name)),
    ...(others ? [h("span", {}, h("span", { className: "mark count", textContent: `…/${formatNumber(others)}` }), sectionKind(section) === "signup" ? t("how many other profiles have an account") : t("how many other profiles are done"))] : []),
    h("span", {}, h("span", { className: "mark on", textContent: "✓" }), sectionKind(section) === "signup" ? t("has an account") : t("done")),
    ...(anySkipped ? [h("span", {}, h("span", { className: "mark skipped", textContent: each[0]!.mark }), t("skipped for that profile"))] : []),
  );
}

const EMPTY_CHIP: Record<Chip, string> = {
  all: t("No sites match these filters."),
  "not-run": t("Every site here has been run."),
  needs: t("No sites here need you."),
  failed: t("No sites here failed."),
  done: t("No sites here are done yet."),
  skipped: t("No sites here are skipped."),
};

/** Whether any of the list's filters leaves sites out: the search, a chip, the category or the profiles menu, or New. */
function filtered(): boolean {
  return !!filterText() || chip !== "all" || categoryFilter !== "all" || accountFilter !== "all" || newOnly;
}

/** Every filter back to all, the search emptied: the section's whole list. */
function clearFilters(): void {
  ($("site-filter") as HTMLInputElement).value = "";
  chip = "all";
  categoryFilter = "all";
  accountFilter = "all";
  newOnly = false;
  renderSites();
  $("site-filter").focus();
}

/**
 * In the list's place while it has no rows: why (no sites yet, or their catalog not loaded; or
 * nothing the filters let through, naming a search), and Show all sites where filters left them out.
 */
function renderEmpty(shownCount: number, finished: number): void {
  const empty = $("sites-empty");
  empty.hidden = !!shownCount;
  if (shownCount) return;
  const text = filterText();
  // Every site the filters let through is done, and left out: Show finished lists them.
  const allDone = !!finished;
  const searchedFor = ($("site-filter") as HTMLInputElement).value.trim();
  const why = !sites.length ? (sitesSource.message ? localize(sitesSource.message) : t("No sites yet."))
    : allDone ? tn(finished, "The one site here is done.", "All {n} sites here are done.")
    : text ? (chip !== "all" || categoryFilter !== "all" || accountFilter !== "all" || newOnly ? t("No sites match “{search}” with these filters.", { search: searchedFor }) : t("No sites match “{search}”.", { search: searchedFor }))
    : chip === "all" || !passing("chip").length ? EMPTY_CHIP.all : EMPTY_CHIP[chip];
  // A search that found nothing may be a site to add: offered to suggest, by the name searched for.
  const searched = text && sites.length && !allDone ? ($("site-filter") as HTMLInputElement).value.trim() : "";
  const offer = !!searched && !!suggest?.available();
  const signature = JSON.stringify([why, sites.length && filtered(), allDone, offer]);
  if (empty.dataset.signature === signature) return;
  empty.dataset.signature = signature;
  const action = allDone
    ? h("button", { className: "link", type: "button", textContent: t("Show finished") })
    : h("button", { className: "link", type: "button", textContent: t("Show all sites") });
  action.addEventListener("click", allDone ? () => {
    showFinished = true;
    renderSites();
  } : clearFilters);
  const ask = h("button", { className: "link", type: "button", textContent: t("Suggest it as a site to add") });
  ask.addEventListener("click", () => suggest?.open(($("site-filter") as HTMLInputElement).value.trim()));
  empty.replaceChildren(h("p", { textContent: why }), ...(sites.length && (allDone || filtered()) ? [h("div", { className: "sites-empty-actions" }, action, ...(offer ? [ask] : []))] : []));
}

// The list itself: a row per site, under a heading per category, made only while in view

/** A heading over a category's sites, which folds them, or a site's row. */
type ListItem = { type: "group"; category: Category; count: number; done: number; hidden: boolean; open: boolean } | { type: "site"; site: SiteInfo };

/** Heights in the list, in CSS pixels, as styles.css lays them out. */
const ROW_HEIGHT = 52;
/** A row whose run waits on the user, its Reload, Skip and Continue on a line of their own. */
const WAITING_HEIGHT = 92;
const GROUP_HEIGHT = 34;

/** The rows' Run buttons' reason to be greyed out, as of the last render. */
let rowWhy = "";

/** A site's row in the list, made once and updated each time it is in view. */
interface SiteRow {
  li: HTMLLIElement;
  /** New since the last visit (seenSites.ts). */
  fresh: HTMLElement;
  sub: HTMLElement;
  marks: HTMLElement;
  pill: HTMLElement;
  when: HTMLTimeElement;
  run: HTMLButtonElement;
  actions: HTMLElement;
  skip: HTMLButtonElement;
}

/** Which saved password a site's account was made with, short enough for its row. */
const PASSWORD_LABELS: Record<PasswordVariant, string> = { main: t("Main password"), "no-special": t("No-special password"), long: t("Long password"), "long-special": t("Long + special"), site: t("Site password") };

const rows = new Map<string, SiteRow>();
const groupRows = new Map<Category, HTMLLIElement>();

function rowOf(site: SiteInfo): SiteRow {
  const made = rows.get(site.id);
  if (made) return made;
  const [lead] = nameParts(site.name);
  const pill = h("span", { className: "pill" });
  const when = h("time", { className: "site-when" });
  const sub = h("span", { className: "site-sub" });
  const marks = h("span", { className: "site-marks" });
  // Out of the Tab order: the row takes the keys (Enter runs it), and a click still works.
  const run = h("button", { className: "secondary run", type: "button", tabIndex: -1 });
  // The row keeps the keyboard: the button is greyed out while the site runs, which drops focus.
  run.addEventListener("click", () => {
    li.focus({ preventScroll: true });
    void runOne(site.id);
  });
  const { el: actions, skip } = handOffControls();
  const fresh = h("span", { className: "new-badge", textContent: t("New"), title: t("Added since you last opened OneProfile") });
  const li = h(
    "li",
    { className: "site", id: `site-${site.id}`, tabIndex: -1 },
    h("div", { className: "site-main" }, h("span", { className: "site-line" }, h("span", { className: "site-name", textContent: lead, title: site.name }), fresh), sub),
    // With more than one profile, their marks take the last run's date's place under the pill (its tooltip keeps the date).
    h("div", { className: "site-state" }, pill, marks, when),
    run,
    actions,
  );
  li.dataset.id = site.id;
  li.setAttribute("aria-label", site.name);
  const row = { li, fresh, sub, marks, pill, when, run, actions, skip };
  rows.set(site.id, row);
  return row;
}

function updateRow(row: SiteRow, site: SiteInfo, why: string): void {
  const { state, className, label, title, at } = siteState(site);
  // The run waits on the user: its row carries Reload, Skip and Continue.
  const waiting = state === "needs-user";
  row.li.classList.toggle("waiting", waiting);
  row.fresh.hidden = !newSites.has(site.id);
  row.li.setAttribute("aria-label", newSites.has(site.id) ? t("{site}, new", { site: site.name }) : site.name);
  row.pill.className = `pill ${className}`;
  row.pill.textContent = label;
  row.pill.title = title;
  row.when.textContent = at ? whenOf(at) : "";
  row.when.dateTime = at ?? "";
  row.when.title = at ? t("Last run {at}", { at: timeOf(at) }) : "";
  // Another saved password than the main one, where its account was made with it, first so a
  // narrow row keeps it; then its other brands or its domain. The tooltip names any.
  const record = records.get(site.id);
  const signIn = record?.account === "created" ? record.password : undefined;
  const about = nameParts(site.name)[1] || site.domain;
  row.sub.textContent = [...(signIn && signIn !== "main" ? [PASSWORD_LABELS[signIn]] : []), about].join(" · ");
  row.sub.title = [...(signIn ? [t("The account was created with {password}: sign in with that one", { password: tr(PASSWORD_NAMES[signIn]) })] : []), about].join("\n");
  renderMarks(row.marks, site);
  row.run.hidden = waiting;
  // The pill says where it stands, so the button needs only the one word.
  row.run.textContent = t("Run");
  row.run.disabled = !!why;
  row.run.title = state === "running" ? t("This site is running") : why || (state === "idle" ? t("Run {site}", { site: site.name }) : t("Run {site} again", { site: site.name }));
  row.actions.hidden = !waiting;
  row.skip.title = skipTitle();
}

/**
 * A row's marks with more than one profile: each profile's initials, ticked where it has an
 * account (or is done). With more than MARKS_EACH, the profile in use's, then how many of the
 * others have one, so the row's narrow column holds them however many profiles there are.
 */
function renderMarks(el: HTMLElement, site: SiteInfo): void {
  const all = profileMarks();
  if (all.length < 2) {
    el.replaceChildren();
    return;
  }
  const marks = all.length > MARKS_EACH ? all.filter((p) => p.active) : all;
  const others = all.length > MARKS_EACH ? all.filter((p) => !p.active) : [];
  const made = others.filter((p) => madeOn(p.id, site.id));
  const count = h("span", { className: `mark count${made.length === others.length ? " on" : ""}`, textContent: `${made.length ? "✓" : ""}${formatNumber(made.length)}/${formatNumber(others.length)}` });
  count.title = [site.kind === "signup" ? t("Other profiles with an account here: {made} of {total}", { made: made.length, total: others.length }) : t("Other profiles done here: {made} of {total}", { made: made.length, total: others.length }), ...(made.length ? [formatList(made.map((p) => p.name))] : [])].join("\n");
  count.setAttribute("aria-label", count.title);
  el.replaceChildren(...marks.map((p) => {
    const on = progressOn(p.id, site.id);
    const made = on === "account" || on === "done";
    const mark = h("span", { className: `mark${made ? " on" : on === "skipped" ? " skipped" : ""}${p.active ? " active" : ""}`, textContent: made ? `✓${p.mark}` : p.mark });
    const profile = p.active ? t("{profile} (in use)", { profile: p.name }) : p.name;
    mark.title = on === "account" ? t("{profile} has an account", { profile }) : on === "done" ? t("{profile} is done", { profile }) : on === "skipped" ? t("{profile} skips this site", { profile })
      : site.kind === "signup" ? t("{profile} has no account yet", { profile }) : t("{profile} isn't done yet", { profile });
    mark.setAttribute("aria-label", mark.title);
    return mark;
  }), ...(others.length ? [count] : []));
  el.title = site.kind === "signup" ? t("Which profiles have an account here") : t("Which profiles are done here");
}

function groupRow(item: Extract<ListItem, { type: "group" }>): HTMLLIElement {
  let li = groupRows.get(item.category);
  if (!li) {
    li = h("li", { className: "site-group", tabIndex: -1 }, h("span", { className: "group-name" }), h("span", { className: "group-done" }));
    li.setAttribute("role", "button");
    const category = item.category;
    li.addEventListener("click", () => toggleGroup(category));
    groupRows.set(item.category, li);
  }
  const name = tr(CATEGORIES[item.category].name);
  li.querySelector(".group-name")!.replaceChildren(name, h("span", { className: "tab-count", textContent: formatNumber(item.count) }));
  // Its done sites are counted whether listed or left out (Show finished), saying which.
  li.querySelector(".group-done")!.textContent = item.done ? (item.hidden ? t("{count} done, hidden", { count: item.done }) : t("{count} done", { count: item.done })) : "";
  li.setAttribute("aria-expanded", String(item.open));
  li.setAttribute("aria-label", item.hidden && item.done
    ? tn(item.count, "{category}, {n} site listed, {done} done and hidden", "{category}, {n} sites listed, {done} done and hidden", { category: name, done: item.done })
    : tn(item.count, "{category}, {n} site, {done} done", "{category}, {n} sites, {done} done", { category: name, done: item.done }));
  li.title = item.open ? t("Fold the sites in {category}", { category: name }) : t("Show the sites in {category}", { category: name });
  return li;
}

function toggleGroup(category: Category, open?: boolean): void {
  const set = folded[section];
  if (open ?? set.has(category)) set.delete(category);
  else set.add(category);
  renderSites();
}

/**
 * The list's items: the sites, under a heading per category where they are of more than one
 * (a search opens folded ones, so nothing it finds is hidden), each category alphabetical.
 */
function listItems(shown: SiteInfo[], listed: SiteInfo[] = shown): ListItem[] {
  const byCategory = new Map<Category, SiteInfo[]>();
  for (const site of shown) byCategory.set(site.category, [...(byCategory.get(site.category) ?? []), site]);
  if (byCategory.size < 2) return shown.map((site) => ({ type: "site", site }));
  const searching = !!filterText();
  return CATEGORY_ORDER.filter((c) => byCategory.has(c)).flatMap((category): ListItem[] => {
    const list = byCategory.get(category)!;
    const open = searching || !folded[section].has(category);
    // Counted among all the filters let through: the done ones too, where they're left out.
    const done = listed.filter((s) => s.category === category && standingOf(s.id) === "done").length;
    return [{ type: "group", category, count: list.length, done, hidden: shown !== listed, open }, ...(open ? list.map((site): ListItem => ({ type: "site", site })) : [])];
  });
}

const siteList = initVirtualList<ListItem>({
  scroller: $("sites-scroll"),
  list: $("sites"),
  key: (item) => (item.type === "group" ? `group:${item.category}` : `site:${item.site.id}`),
  height: (item) => (item.type === "group" ? GROUP_HEIGHT : states.get(item.site.id) === "needs-user" ? WAITING_HEIGHT : ROW_HEIGHT),
  render(item) {
    if (item.type === "group") return groupRow(item);
    const row = rowOf(item.site);
    updateRow(row, item.site, rowWhy);
    return row.li;
  },
  onKey(item, event) {
    if (item.type === "site") {
      if (event.key !== "Enter") return;
      event.preventDefault();
      const run = rows.get(item.site.id)?.run;
      if (run && !run.hidden && !run.disabled) run.click();
    } else if (event.key === "Enter" || event.key === " " || event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      if (event.key === "ArrowLeft" && !item.open) return;
      if (event.key === "ArrowRight" && item.open) return;
      toggleGroup(item.category);
    }
  },
  onExit: () => $("site-filter").focus(),
});

/** Scrolls a site's row into view, opening its category if folded. */
function revealSite(id: string): void {
  const site = sites.find((s) => s.id === id);
  if (site && folded[inSection(site, section) ? section : site.kind].delete(site.category)) renderSites();
  siteList.reveal(`site:${id}`);
}

function renderSites(): void {
  const busy = isBusy();
  const why = whyNotRun(busy);
  const counts = new Map(SITE_SECTIONS.map((tab) => [tab, sites.filter((s) => inSection(s, tab)).length]));
  // A section with no sites yet (Quotes, until its first site) shows no tab; Prequalification and
  // Sign-ups always do.
  const tabs = SITE_SECTIONS.filter((tab) => counts.get(tab) || tab === "prequal" || tab === "signup");
  // Three or more tabs share the row: those with a short name then go by it, and four stack
  // each count under its name.
  const short = tabs.length > 2;
  const bar = document.querySelector(".tabs")!;
  bar.classList.remove("tight", "snug", "wrapped");
  bar.classList.toggle("stacked", tabs.length > 3);
  for (const tab of SITE_SECTIONS) {
    const count = counts.get(tab)!;
    const button = $(`tab-${tab}`);
    button.setAttribute("aria-selected", String(tab === section));
    button.tabIndex = tab === section ? 0 : -1;
    button.hidden = !tabs.includes(tab);
    // Ungrouped (1488): a grouped 1,488 would stack the English tabs, which fit beside their counts.
    button.replaceChildren((short && SHORT_TITLES[tab]) || KIND_TITLES[tab], h("span", { className: "tab-count", textContent: formatNumber(count, { useGrouping: false }) }));
    button.setAttribute("aria-label", tn(count, "{section}, {n} site", "{section}, {n} sites", { section: KIND_TITLES[tab] }));
    const sites = tn(count, "{section}: {n} site", "{section}: {n} sites", { section: KIND_TITLES[tab] });
    button.title = SECTION_NOTES[tab] ? t("{sites}. {note}", { sites, note: SECTION_NOTES[tab] }) : SECTION_WARNINGS[tab] ? `${sites}. ${SECTION_WARNINGS[tab]}` : sites;
  }
  // The section's own warning, under its tabs, while its list shows.
  const warning = $("section-note");
  warning.hidden = !SECTION_WARNINGS[section];
  warning.textContent = SECTION_WARNINGS[section] ?? "";
  // A language's names that don't fit beside their counts stack them too, and smaller where even
  // then they don't (test/i18nFit.test.ts keeps each language within the smaller size).
  // First less padding, which is all the English's three tabs and counts need (1.3.8's row, by a
  // couple of pixels); then, where that isn't enough, stacked.
  if (!bar.classList.contains("stacked") && bar.scrollWidth > bar.clientWidth) bar.classList.add("snug");
  if (bar.classList.contains("snug") && bar.scrollWidth > bar.clientWidth) bar.classList.replace("snug", "stacked");
  if (bar.scrollWidth > bar.clientWidth) bar.classList.add("tight");
  // Five tabs a language's names don't fit one row of even then: two rows, as many to a row as fit.
  if (bar.scrollWidth > bar.clientWidth) bar.classList.add("wrapped");
  const yolo = $("yolo") as HTMLButtonElement;
  const count = counts.get(section)!;
  yolo.disabled = !!why || !count;
  yolo.title = why || RUN_ALL[section](count);
  // Without a profile, the list says why every button is greyed out.
  $("sites-note").hidden = !!profile;
  $("sites-note").textContent = whyNotRun(false);
  const byCategory = passing("category");
  renderCategoryMenu(byCategory);
  renderQuickChips(byCategory);
  renderAccountsMenu(passing("accounts"));
  renderChips(passing("chip"));
  const listed = passing();
  const shown = hidingFinished() ? listed.filter((s) => standingOf(s.id) !== "done") : listed;
  renderFinishedToggle(listed);
  renderEmpty(shown.length, shown.length ? 0 : listed.length);
  $("sites-scroll").hidden = !shown.length;
  rowWhy = why;
  siteList.setItems(listItems(shown, listed));

  keepFocus(() => {
    renderNeeds();
    renderYolo();
    renderPanel();
    renderOverview();
    healthCard?.render();
    adminView?.render();
    offersBoard?.render();
    welcomeList?.render();
  });
  switcher?.render();
}

async function runOne(siteId: string): Promise<void> {
  try {
    await api.runSite(siteId);
  } catch (err) {
    addLog(cleanIpcError(err), true);
  }
}

/** What Skip does to the run waiting on the user. */
function skipTitle(): string {
  return goingYolo()?.attended ? t("Sets this site aside under Needs you again, and goes on to the next") : t("Ends this run, and sets the site aside under Needs you");
}

/** Reload, Skip and Continue, for a site row whose run waits on the user (the panel's header has its own). */
function handOffControls(): { el: HTMLElement; skip: HTMLButtonElement } {
  const reload = h("button", { className: "secondary", type: "button", textContent: t("Reload"), title: t("Loads the site's page in the panel again, for a check or page that got stuck") });
  const skip = h("button", { className: "secondary", type: "button", textContent: t("Skip"), title: skipTitle() });
  const go = h("button", { className: "primary", type: "button", textContent: t("Continue"), title: t("Continues the run once you've done what it asks in the panel ({keys})", { keys: `${KEYS.mod}${KEYS.enter}` }) });
  reload.addEventListener("click", () => api.reload());
  skip.addEventListener("click", () => api.skip());
  go.addEventListener("click", () => api.resume());
  return { el: h("div", { className: "site-actions" }, reload, skip, go), skip };
}

// Needs you: the sites whose last run needs the user, grouped by what for

const NEED_LABELS: Record<Need, string> = {
  "bot-check": t("Bot checks"),
  code: t("Codes and emails"),
  question: t("Questions"),
  review: t("To review"),
};

/** The current section's Needs you sites, by group, in list order: as a pass over them takes them. */
function needsGroups(): Array<[Need, SiteInfo[]]> {
  const ofKind = sites.filter((s) => inSection(s, section));
  return NEEDS.map((need): [Need, SiteInfo[]] => [need, ofKind.filter((s) => needsYou(records.get(s.id)) === need)]).filter(([, list]) => list.length);
}

/** How many sites a Needs you group lists until Show all, and the groups shown whole. */
const NEEDS_SHOWN = 5;
const needsOpen = new Set<Need>();

/** What the pass confirmation shows, until it's started or cancelled: its plan, and its group or null for all. */
let passPlan: (YoloPlan & { section: SiteSection; need: Need | null }) | null = null;

function renderNeeds(): void {
  const groups = needsGroups();
  const total = groups.reduce((n, [, list]) => n + list.length, 0);
  const marked = sites.filter((s) => inSection(s, section) && records.get(s.id)?.markedDone);
  const card = $("needs-card");
  card.hidden = !total && !passPlan && !marked.length && marking?.card !== "needs";
  if (card.hidden) return;
  const why = whyNotRun(isBusy());
  $("needs-title").textContent = t("Needs you · {count}", { count: total });
  const all = $("needs-all") as HTMLButtonElement;
  // With none left but those marked done, nothing to go through or mark.
  all.hidden = !total;
  all.disabled = !!why || !total;
  all.title = why || tn(total, "Runs it again. It stops where it needs you.", "Runs the {n} again, one at a time. Each stops where it needs you.");
  all.onclick = () => void confirmPass(null);
  const markAll = $("needs-mark-all") as HTMLButtonElement;
  markAll.hidden = !total;
  markAll.disabled = !!why || !total;
  markAll.title = why || tn(total, "Marks it as done. YOLO runs skip it. You can take it back later.", "Marks the {n} as done. YOLO runs skip them. You can take each back later.");
  markAll.onclick = () => askMark("needs", profileList.active, groups.flatMap(([, list]) => list.map((site) => site.id)));
  renderMark("needs");
  renderMarked(marked);
  $("needs-groups").replaceChildren(
    ...groups.flatMap(([need, list]) => {
      const head = h("h3", { className: "needs-group" }, h("span", { textContent: NEED_LABELS[need] }), h("span", { className: "tab-count", textContent: formatNumber(list.length) }));
      // Questions the profile can't answer wait under Profile > Site questions, to answer once.
      const asked = need === "question" ? (profile?.siteQuestions ?? []).filter((q) => !q.answer && list.some((s) => s.id === q.site)).length : 0;
      if (asked) {
        const answer = h("button", { className: "link", type: "button", textContent: t("Answer in profile"), title: tn(asked, "{n} of their questions is under Profile > Site questions. Answer it there and later runs fill it in.", "{n} of their questions are under Profile > Site questions. Answer them there and later runs fill them in.") });
        answer.addEventListener("click", () => openForm("site-questions"));
        head.append(answer);
      }
      // With one group, Go through all does the same.
      if (groups.length > 1) {
        const go = h("button", { className: "link", type: "button", textContent: t("Go through"), disabled: !!why, title: why || tn(list.length, "Runs it again, waiting for you", "Runs these {n} again one at a time, each waiting for you") });
        go.dataset.focus = `needs-go:${need}`;
        go.addEventListener("click", () => void confirmPass(need));
        head.append(go);
      }
      // The first few, and the rest on request: hundreds would bury the cards below.
      const open = needsOpen.has(need) || list.length <= NEEDS_SHOWN + 1;
      const rows = (open ? list : list.slice(0, NEEDS_SHOWN)).map((site) => {
        const reason = localize(records.get(site.id)?.reason ?? "");
        const run = h("button", { className: "secondary", type: "button", textContent: t("Run"), disabled: !!why, title: why || t("Runs it again. It stops where it needs you.") });
        run.dataset.focus = `needs-run:${site.id}`;
        run.addEventListener("click", () => void runOne(site.id));
        return h(
          "li",
          { className: "needs-site" },
          h("span", { className: "site-name", textContent: site.name, title: site.name }),
          run,
          h("p", { className: "needs-reason", textContent: reason, title: reason }),
        );
      });
      const more = list.length > NEEDS_SHOWN + 1 ? [moreButton(open, list.length, `needs-more:${need}`, () => {
        if (!needsOpen.delete(need)) needsOpen.add(need);
        renderNeeds();
      })] : [];
      return [head, h("ol", { className: "needs-list" }, ...rows), ...more];
    }),
  );
}

/** Whether Marked done by you shows all its sites, past its first few. */
let markedOpen = false;

/**
 * The section's sites marked done by the user (SiteRecord.markedDone), folded under Needs you:
 * each with when, what it needed, and Undo, which puts it under Needs you again.
 */
function renderMarked(marked: SiteInfo[]): void {
  const details = $("needs-marked") as HTMLDetailsElement;
  details.hidden = !marked.length;
  $("needs-marked-summary").replaceChildren(t("Marked done by you"), h("span", { className: "tab-count", textContent: formatNumber(marked.length) }));
  if (!marked.length || !details.open) {
    $("needs-marked-list").replaceChildren();
    return void $("needs-marked-more").replaceChildren();
  }
  const open = markedOpen || marked.length <= NEEDS_SHOWN + 1;
  const rows = (open ? marked : marked.slice(0, NEEDS_SHOWN)).map((site) => {
    const record = records.get(site.id)!;
    const undo = h("button", { className: "secondary", type: "button", textContent: t("Undo"), title: t("Puts it under Needs you again, as its last run left it") });
    undo.dataset.focus = `needs-undo:${site.id}`;
    undo.addEventListener("click", () => {
      void api.markDone(null, [site.id], false).then((changed) => {
        if (changed.length) addLog(t("{site} is under Needs you again.", { site: site.name }));
      }, (err) => addLog(cleanIpcError(err), true));
    });
    const reason = t("Marked done {when} · {reason}", { when: timeOf(record.markedDone!), reason: localize(record.reason) });
    return h("li", { className: "needs-site" },
      h("span", { className: "site-name", textContent: site.name, title: site.name }),
      undo,
      h("p", { className: "needs-reason", textContent: reason, title: reason }));
  });
  const more = marked.length > NEEDS_SHOWN + 1 ? [moreButton(open, marked.length, "needs-marked-more", () => {
    markedOpen = !markedOpen;
    renderNeeds();
  })] : [];
  $("needs-marked-list").replaceChildren(...rows);
  $("needs-marked-more").replaceChildren(...more);
}

/** A group's Show all and Show fewer, under its first few rows. */
function moreButton(open: boolean, total: number, focus: string, toggle: () => void): HTMLButtonElement {
  const button = h("button", { className: "link more", type: "button", textContent: open ? t("Show fewer") : t("Show all {count}", { count: total }) });
  button.dataset.focus = focus;
  button.addEventListener("click", toggle);
  return button;
}

async function confirmPass(need: Need | null): Promise<void> {
  closeConfirm();
  try {
    passPlan = { ...(await api.planPass(section, need)), section, need };
  } catch (err) {
    addLog(cleanIpcError(err), true);
    return;
  }
  const { count, test } = passPlan;
  const what = KIND_COUNTS[section](count);
  const parts = [
    need ? t("Go through the {what} under {group}, one at a time?", { what, group: NEED_LABELS[need] }) : tn(count, "Go through the {what} that needs you, one at a time?", "Go through the {what} that need you, one at a time?", { what }),
    t("Each runs again and stops where it needs you. Do what it asks in the panel, then click Continue. Or click Skip to set it aside again."),
    sectionKind(section) === "signup"
      ? test ? t("Each stops on its create button once it is past that.") : t("Each creates a real account once it is past that.")
      : section === "quote"
      ? test ? t("Each stops on the button that shows its quote.") : t("Each asks for its quote once it is past that, and never buys anything.")
      : t("Each waits on its final step for you to review and submit it, then the next one starts."),
  ];
  const message = $("pass-confirm-message");
  // What the run does first, on a line of its own; then how it goes, smaller.
  const [question, ...details] = parts;
  message.replaceChildren(h("span", { className: "yolo-question", textContent: question }), ...(details.length ? [h("span", { className: "yolo-details", textContent: details.join(" ") })] : []));
  if (test) message.append(h("strong", { className: "test-note", textContent: t("Test mode: every run stops before its final button, so nothing is submitted or created.") }));
  ($("pass-go") as HTMLButtonElement).textContent = t("Go through {count}", { count });
  renderNeeds();
  const confirm = $("pass-confirm");
  confirm.hidden = false;
  confirm.scrollIntoView({ block: "nearest" });
}

function closePass(): void {
  passPlan = null;
  $("pass-confirm").hidden = true;
  renderNeeds();
}

async function startPass(): Promise<void> {
  if (!passPlan) return;
  const { section: planned, need, count } = passPlan;
  closePass();
  try {
    await api.startPass(planned, need, count);
  } catch (err) {
    addLog(cleanIpcError(err), true);
  }
}

// Mark all done: the sites under Needs you a profile doesn't want to deal with, recorded done by the user

/**
 * Mark all done's confirm, then its Undo, in the card it was asked from (Needs you, or a run's
 * summary): its profile and sites, and once marked, those it marked.
 */
let marking: { card: "needs" | "yolo"; profile: string; ids: string[]; marked: string[] | null } | null = null;
/** Hides the Undo after a while. */
let markTimer: ReturnType<typeof setTimeout> | undefined;
/** How long the Undo stays: a minute, to look over what was marked first. */
const UNDO_MS = 60_000;

/** Asks, in `card`, to mark the sites `ids` that need `profile` as done. */
function askMark(card: "needs" | "yolo", profile: string, ids: string[]): void {
  clearTimeout(markTimer);
  marking = { card, profile, ids, marked: null };
  renderSites();
  $(`${card}-mark`).scrollIntoView({ block: "nearest" });
}

function closeMark(): void {
  clearTimeout(markTimer);
  marking = null;
  renderSites();
}

/** Marks them, or with `done` false takes the marked ones back; the Undo shows a while after marking. */
async function applyMark(done: boolean): Promise<void> {
  if (!marking) return;
  const { card, profile, ids, marked } = marking;
  try {
    const changed = await api.markDone(profile === profileList.active ? null : profile, done ? ids : marked ?? [], done);
    if (!done) {
      addLog(tn(changed.length, "{n} site is under Needs you again.", "{n} sites are under Needs you again."));
      if (profile !== profileList.active) void refreshOthers();
      return closeMark();
    }
    addLog(profile === profileList.active ? tn(changed.length, "{n} site marked done by you.", "{n} sites marked done by you.")
      : tn(changed.length, "{n} site of {profile} marked done by you.", "{n} sites of {profile} marked done by you.", { profile: profileName(profile) }));
    marking = { card, profile, ids, marked: changed };
    clearTimeout(markTimer);
    markTimer = setTimeout(closeMark, UNDO_MS);
    // Another profile's marks on the rows, and what its part of a run still has to mark, follow.
    if (profile !== profileList.active) void refreshOthers();
    renderSites();
  } catch (err) {
    addLog(cleanIpcError(err), true);
    closeMark();
  }
}

/** Another profile's outcomes changed here (Mark all done for it): its marks on the rows and its part of the run of several read again. */
async function refreshOthers(): Promise<void> {
  pastGroups.clear();
  await Promise.all([loadProgress(), api.yoloGroup().then((next) => (group = next))]).catch(() => undefined);
  renderSites();
}

/** Mark all done's confirm, or its Undo, in `card`, where it was asked from. */
function renderMark(card: "needs" | "yolo"): void {
  const banner = $(`${card}-mark`);
  banner.hidden = marking?.card !== card;
  if (!marking || banner.hidden) return void banner.replaceChildren();
  const { profile, ids, marked } = marking;
  const other = profile === profileList.active ? null : profileName(profile);
  if (marked) {
    const n = marked.length;
    const undo = h("button", { className: "secondary", type: "button", textContent: t("Undo"), title: tn(n, "Puts it under Needs you again", "Puts them under Needs you again") });
    undo.dataset.focus = `${card}-mark-undo`;
    undo.addEventListener("click", () => void applyMark(false));
    banner.replaceChildren(h("p", { textContent: other
      ? tn(n, "Marked {profile}'s {n} site done. YOLO runs will skip it.", "Marked {profile}'s {n} sites done. YOLO runs will skip them.", { profile: other })
      : tn(n, "Marked {n} site done. YOLO runs will skip it.", "Marked {n} sites done. YOLO runs will skip them.") }), h("div", { className: "banner-actions" }, undo));
    return;
  }
  const n = ids.length;
  const cancel = h("button", { className: "secondary", type: "button", textContent: t("Cancel") });
  cancel.addEventListener("click", closeMark);
  const go = h("button", { className: "primary", type: "button", textContent: t("Mark {count} done", { count: n }) });
  go.dataset.focus = `${card}-mark-go`;
  go.addEventListener("click", () => void applyMark(true));
  banner.replaceChildren(
    h("p", { textContent: other
      ? tn(n, "Mark {profile}'s {n} site under Needs you as done? YOLO runs will skip it. Why it needed you is kept. To take it back, click Undo now, or later use Marked done by you under Needs you, with {profile} in use.", "Mark {profile}'s {n} sites under Needs you as done? YOLO runs will skip them. Why each needed you is kept. To take them back, click Undo now, or later take them back one at a time from Marked done by you under Needs you, with {profile} in use.", { profile: other })
      : tn(n, "Mark the {n} site under Needs you as done? YOLO runs will skip it. Why it needed you is kept. To take it back, click Undo now, or later use Marked done by you under Needs you.", "Mark the {n} sites under Needs you as done? YOLO runs will skip them. Why each needed you is kept. To take them back, click Undo now, or later take them back one at a time from Marked done by you under Needs you.") }),
    h("div", { className: "banner-actions" }, cancel, go),
  );
}

// YOLO runs: every site in a section, one after another

/** A count of a section's sites, in words: "3 sign-ups". */
const KIND_COUNTS: Record<SiteSection, (n: number) => string> = {
  prequal: (n) => tn(n, "{n} prequalification", "{n} prequalifications"),
  hardpull: (n) => tn(n, "{n} hard pull application", "{n} hard pull applications"),
  signup: (n) => tn(n, "{n} sign-up", "{n} sign-ups"),
  simple: (n) => tn(n, "{n} simple sign-up", "{n} simple sign-ups"),
  quote: (n) => tn(n, "{n} quote", "{n} quotes"),
};
/** What YOLO does, in its tooltip: runs all the section's sites. */
const RUN_ALL: Record<SiteSection, (n: number) => string> = {
  prequal: (n) => tn(n, "Run the {n} prequalification", "Run all {n} prequalifications one after another"),
  hardpull: (n) => tn(n, "Fill the {n} hard pull application, for you to submit", "Fill all {n} hard pull applications one after another, for you to submit"),
  signup: (n) => tn(n, "Run the {n} sign-up", "Run all {n} sign-ups one after another"),
  simple: (n) => tn(n, "Run the {n} simple sign-up", "Run all {n} simple sign-ups one after another"),
  quote: (n) => tn(n, "Run the {n} quote", "Run all {n} quotes one after another"),
};
/** A site of the section, in a list of what each kind does: "a sign-up". */
const KIND_ONE: Record<SiteSection, string> = { prequal: t("prequalification"), hardpull: t("hard pull application"), signup: t("sign-up"), simple: t("simple sign-up"), quote: t("quote") };
/** Each section's tab, card and overview title. */
const KIND_TITLES: Record<SiteSection, string> = { prequal: t("Prequalification"), hardpull: t("Hard pull"), signup: t("Sign-ups"), simple: t("Simple sign-ups"), quote: t("Quotes") };
/** A tab's name where three or more share the row. */
const SHORT_TITLES: Partial<Record<SiteSection, string>> = { prequal: t("Prequal"), simple: t("Simple") };
/** What a section's sites have in common where its name doesn't say, for its tab and its Overview card. */
const SECTION_NOTES: Partial<Record<SiteSection, string>> = { simple: t("Sign-ups that ask for no SSN or other ID, and need no code or link from your email") };
/**
 * What a section's list says under its tabs, and its Overview card under its title, where its
 * sites need saying plainly before anything runs: Hard pull's, that each is a hard credit check.
 */
const SECTION_WARNINGS: Partial<Record<SiteSection, string>> = { hardpull: t("Credit applications. Each one you submit is a hard credit check: it can lower your score and stays on your credit report for about two years.") };

/** A YOLO run's title: its section's, or Everything for a run of every section. */
function scopeTitle(scope: YoloScope): string {
  return scope === EVERYTHING ? t("Everything") : KIND_TITLES[scope];
}

/** Sites standing where, counted: "3 done", "2 need you". */
const STANDING_TALLY: Record<Standing, (n: number) => string> = {
  done: (n) => tn(n, "{n} done", "{n} done"),
  needs: (n) => tn(n, "{n} needs you", "{n} need you"),
  failed: (n) => tn(n, "{n} failed", "{n} failed"),
  other: (n) => tn(n, "{n} stopped", "{n} stopped"),
  skipped: (n) => tn(n, "{n} skipped", "{n} skipped"),
  "not-run": (n) => tn(n, "{n} not run", "{n} not run"),
};

/** A YOLO run's sites in one state, counted for its summary: "3 done", "2 need you". */
const YOLO_TALLY: Record<YoloState, (n: number) => string> = {
  queued: (n) => tn(n, "{n} queued", "{n} queued"),
  running: (n) => tn(n, "{n} running", "{n} running"),
  done: (n) => tn(n, "{n} done", "{n} done"),
  "needs-user": (n) => tn(n, "{n} needs you", "{n} need you"),
  failed: (n) => tn(n, "{n} failed", "{n} failed"),
  stopped: (n) => tn(n, "{n} stopped", "{n} stopped"),
  skipped: (n) => tn(n, "{n} skipped", "{n} skipped"),
};

const YOLO_LABELS: Record<YoloState, string> = {
  queued: t("Queued"),
  running: t("Running"),
  done: t("Done"),
  "needs-user": t("Needs you"),
  failed: t("Failed"),
  stopped: t("Stopped"),
  skipped: t("Skipped"),
};

/** The latest YOLO run of each section, and of every section, as main last sent it. */
const yoloRuns: Partial<Record<YoloScope, YoloRun>> = {};
/** The latest pass over Needs you, going on or ended this session. */
let pass: YoloRun | null = null;
/**
 * What the confirmation shows, until it's started or cancelled: a new YOLO run's plan, of the
 * section shown or of every section, as its pick has it (`picks`), or with `resume` the sites a
 * run didn't get to. Its lead profile's: the first of those it runs (`ticked`).
 */
let plan: (YoloPlan & { resume: boolean }) | null = null;
/** A new YOLO run's two plans, the section's and Everything's, which the confirmation picks between; null for a Continue. */
let picks: { section: YoloPlan; everything: YoloPlan } | null = null;
/** A new run's plans of each saved profile, by id, the lead's too (docs/multi-profile-runs.md). */
let newPlans = new Map<string, { section: YoloPlan; everything: YoloPlan }>();
/** A Continue's: each saved profile's last run of its section with sites it didn't get to. */
let leftPlans = new Map<string, ResumePlan>();
/** The profiles the confirmation runs, in the profile menu's order: the one in use to start with. */
let ticked: string[] = [];
/** Each of them's Sites at once, where several run at once: the computer's most split evenly to start with. */
const shares = new Map<string, number>();

/** The most sites a YOLO run takes at once on this computer (yoloQueue.ts parallelLimit), as the main process says. */
let maxParallel = 1;

/** The Sites at once choices, 1 to this computer's most, and what sets that most. */
function renderParallelChoices(): void {
  const select = $("yolo-parallel") as HTMLSelectElement;
  select.replaceChildren(...Array.from({ length: maxParallel }, (_, i) => h("option", { value: String(i + 1), textContent: String(i + 1) })));
  $("yolo-parallel-note").textContent = parallelNote(maxParallel);
}

function goingYolo(): YoloRun | undefined {
  return [...Object.values(yoloRuns), ...(pass ? [pass] : []), ...(group?.parts.map((part) => part.run) ?? [])].find((run) => !run.endedAt && !run.interrupted);
}

/** Profile `id`'s name, as the profile menu has it. */
function profileName(id: string): string {
  return profileList.profiles.find((p) => p.id === id)?.name ?? t("A profile");
}

async function confirmYolo(): Promise<void> {
  const active = profileList.active;
  try {
    const [ofSection, everything] = await Promise.all([api.planYolo(section), api.planYolo(EVERYTHING)]);
    newPlans = new Map([[active, { section: ofSection, everything }]]);
    // The other saved profiles', each read in its own profile: one that can't be is left out.
    const others = profileList.saved.filter((id) => id !== active);
    const theirs = await Promise.all(others.map((id) => Promise.all([api.planYolo(section, id), api.planYolo(EVERYTHING, id)]).then(([s, e]) => [id, { section: s, everything: e }] as const, () => null)));
    for (const entry of theirs) if (entry) newPlans.set(entry[0], entry[1]);
  } catch (err) {
    addLog(cleanIpcError(err), true);
    return;
  }
  leftPlans = new Map();
  ($("yolo-include-done") as HTMLInputElement).checked = false;
  // Hard pull is left out of Everything unless picked, each time.
  ($("yolo-include-hardpull") as HTMLInputElement).checked = false;
  // The section shown, one at a time, for the profile in use, unless picked otherwise, each time.
  ($("yolo-scope-section") as HTMLInputElement).checked = true;
  ($("yolo-parallel") as HTMLSelectElement).value = "1";
  tick([active]);
  closePass();
  renderConfirm();
}

/** The confirmation's pick between the section shown and every section. */
function pickScope(): void {
  if (!picks || plan?.resume) return;
  plan = { ...pickedOf(picks), resume: false };
  renderConfirm();
}

/** Whether the confirmation's Everything takes the Hard pull applications too: only where picked. */
function hardPullPicked(): boolean {
  return ($("yolo-scope-everything") as HTMLInputElement).checked && ($("yolo-include-hardpull") as HTMLInputElement).checked;
}

/**
 * The plan the confirmation runs of a profile's two: the section shown's, or Everything's, with
 * its Hard pull applications, last, where they are picked (YoloPlan.hardPull).
 */
function pickedOf(of: { section: YoloPlan; everything: YoloPlan }): YoloPlan {
  if (!($("yolo-scope-everything") as HTMLInputElement).checked) return of.section;
  const hard = hardPullPicked() ? of.everything.hardPull : undefined;
  if (!hard) return of.everything;
  return { ...of.everything, count: of.everything.count + hard.count, done: of.everything.done + hard.done, sections: [...(of.everything.sections ?? []), { section: "hardpull", count: hard.count, done: hard.done }] };
}

/**
 * The profiles the confirmation runs (`ids`, put in the profile menu's order), its lead plan the
 * first's, and where there are several, the computer's Sites at once split evenly between them.
 */
function tick(ids: readonly string[]): void {
  ticked = profileList.profiles.map((p) => p.id).filter((id) => ids.includes(id));
  const lead = ticked[0];
  if (lead === undefined) return;
  shares.clear();
  if (ticked.length > 1) splitShares(maxParallel, ticked.length).forEach((n, i) => shares.set(ticked[i]!, n));
  if (plan?.resume) return;
  picks = newPlans.get(lead) ?? null;
  if (!picks) return;
  plan = { ...pickedOf(picks), resume: false };
}

async function confirmResume(run: YoloRun): Promise<void> {
  closePass();
  picks = null;
  newPlans = new Map();
  const left = yoloLeft(run);
  const active = profileList.active;
  // The other profiles of the same start, whose runs it continues with this one's.
  const others = run.group ? await api.resumePlans(run.kind).catch(() => []) : [];
  leftPlans = new Map([[active, { profile: active, name: profileName(active), left: left.length, test: run.test, parallel: run.parallel ?? 1 }], ...others.filter((p) => p.profile !== active && p.test === run.test).map((p) => [p.profile, p] as const)]);
  plan = { kind: run.kind, count: left.length, done: 0, test: run.test, resume: true, ...(run.kind === EVERYTHING ? { sections: sectionsOf(left) } : {}) };
  tick([active, ...others.filter((p) => p.profile !== active && p.test === run.test && p.group === run.group).map((p) => p.profile)]);
  // Each with its Sites at once as it ran, as many as this computer takes (a run started on a bigger one goes on with fewer).
  if (ticked.length > 1) fitShares(ticked.map((id) => leftPlans.get(id)!.parallel), maxParallel).forEach((n, i) => shares.set(ticked[i]!, n));
  ($("yolo-parallel") as HTMLSelectElement).value = String(Math.min(run.parallel ?? 1, maxParallel));
  renderConfirm();
}

/** How many sites at once the confirmation has picked, of one profile alone. */
function pickedParallel(): number {
  return Number(($("yolo-parallel") as HTMLSelectElement).value) || 1;
}

/** The sites the confirmed run would take of profile `id`: its plan's, and its done ones if they're included; a Continue's, those left. */
function countFor(id: string): number {
  if (!plan) return 0;
  if (plan.resume) return leftPlans.get(id)?.left ?? 0;
  const of = newPlans.get(id);
  if (!of) return 0;
  const picked = pickedOf(of);
  return picked.count + (($("yolo-include-done") as HTMLInputElement).checked ? picked.done : 0);
}

/** The sites the confirmed run would take: each of its profiles'. */
function plannedCount(): number {
  return ticked.reduce((n, id) => n + countFor(id), 0);
}

/** Each of its profiles' part, as the run is started or continued: its sites and how many at once. */
function pickedShares(): YoloShare[] {
  return ticked.filter((id) => countFor(id)).map((id) => {
    const count = countFor(id);
    return { profile: id, count, parallel: Math.max(1, Math.min(ticked.length > 1 ? shares.get(id) ?? 1 : pickedParallel(), count)) };
  });
}

/**
 * The confirmation's Profiles, with several saved: each a line, ticked to run it, its sites
 * counted, and where several are ticked, its share of the computer's Sites at once, which the
 * others' choices leave room for.
 */
function renderProfilePicks(): void {
  const listed = profileList.profiles.map((p) => p.id).filter((id) => (plan?.resume ? leftPlans : newPlans).has(id));
  const fieldset = $("yolo-profiles");
  fieldset.hidden = listed.length < 2;
  if (fieldset.hidden) return;
  const several = ticked.length > 1;
  const taken = (except: string) => ticked.filter((id) => id !== except).reduce((n, id) => n + (shares.get(id) ?? 1), 0);
  $("yolo-profile-list").replaceChildren(...listed.map((id) => {
    const count = countFor(id);
    const on = ticked.includes(id);
    const box = h("input", { type: "checkbox", checked: on, disabled: (!count && !on) || (on && ticked.length === 1) });
    box.dataset.focus = `yolo-profile:${id}`;
    box.addEventListener("change", () => {
      tick(box.checked ? [...ticked, id] : ticked.filter((t) => t !== id));
      renderConfirm();
    });
    const name = profileName(id);
    const row = h("div", { className: "yolo-profile" },
      h("label", { className: "include-done", title: on && ticked.length === 1 ? t("The run takes at least one profile") : count ? tn(count, "Runs {profile}'s {n} site", "Runs {profile}'s {n} sites", { profile: name }) : t("{profile} has no sites to run here", { profile: name }) },
        box, h("span", { className: "profile-pick-name", textContent: id === profileList.active ? t("{profile} (in use)", { profile: name }) : name }), h("span", { className: "tab-count", textContent: formatNumber(count) })));
    if (several && on) {
      const most = Math.max(1, maxParallel - taken(id));
      const select = h("select", { className: "theme", title: t("How many of {profile}'s sites run at the same time", { profile: name }) },
        ...Array.from({ length: most }, (_, i) => h("option", { value: String(i + 1), textContent: String(i + 1) })));
      select.value = String(Math.min(shares.get(id) ?? 1, most));
      select.dataset.focus = `yolo-share:${id}`;
      select.addEventListener("change", () => {
        shares.set(id, Number(select.value));
        renderConfirm();
      });
      row.append(h("label", { className: "yolo-share" }, h("span", { textContent: t("At once") }), select));
    }
    return row;
  }));
  const used = ticked.reduce((n, id) => n + (shares.get(id) ?? 1), 0);
  $("yolo-profiles-note").hidden = !several;
  $("yolo-profiles-note").textContent = t("{used} of this computer's {most} at once, shared by the profiles", { used, most: maxParallel });
}

/**
 * What the run does to each of its sites of a kind, in a sentence: "Each" one (a section's run),
 * or "Each sign-up" (`noun`, an Everything run's).
 */
function whatEach(kind: SiteInfo["kind"], test: boolean, noun = ""): string {
  if (kind === "hardpull") {
    if (test) return noun ? t("Each {kind} stops before the step that sends it, so nothing is submitted.", { kind: noun }) : t("Each stops before the step that sends it, so nothing is submitted.");
    return noun
      ? t("Each {kind} is filled up to the step that sends it, then waits under Needs you for you to review and submit it yourself.", { kind: noun })
      : t("Each is filled up to the step that sends it, then waits under Needs you for you to review and submit it yourself.");
  }
  if (kind === "signup") {
    if (test) return noun ? t("Each {kind} is filled with your saved profile and account password, up to its create button.", { kind: noun }) : t("Each is filled with your saved profile and account password, up to its create button.");
    return noun ? t("Each {kind} creates a real account with your saved profile and account password.", { kind: noun }) : t("Each creates a real account with your saved profile and account password.");
  }
  if (test) return noun ? t("Each {kind} is filled up to its final step and never submitted.", { kind: noun }) : t("Each is filled up to its final step and never submitted.");
  return noun
    ? t("Each {kind} is filled up to its final step. It is submitted only if that page says checking won't affect your credit score and doesn't mention a hard inquiry. Any other waits for you to review and submit it.", { kind: noun })
    : t("Each is filled up to its final step. It is submitted only if that page says checking won't affect your credit score and doesn't mention a hard inquiry. Any other waits for you to review and submit it.");
}

function renderConfirm(): void {
  if (!plan) return;
  const { kind: planned, test, resume } = plan;
  const count = plannedCount();
  const several = ticked.length > 1;
  const active = profileList.active;
  const lead = ticked[0] ?? active;
  // Each profile's plan of the section shown or of every section, a new run's: what it runs, and those done it leaves out.
  const planOf = (id: string) => {
    const of = newPlans.get(id);
    return resume || !of ? null : pickedOf(of);
  };
  const done = ticked.reduce((n, id) => n + (planOf(id)?.done ?? 0), 0);
  const total = ticked.reduce((n, id) => n + (resume ? countFor(id) : (planOf(id)?.count ?? 0) + (planOf(id)?.done ?? 0)), 0);
  const parallel = Math.min(pickedParallel(), Math.max(count, 1));
  const order = parallel > 1 ? t("up to {count} at a time", { count: parallel }) : t("one after another");
  const everything = planned === EVERYTHING;
  const sites = (n: number) => (everything ? tn(n, "{n} site in every section", "{n} sites in every section") : KIND_COUNTS[planned](n));
  const accounts = everything || sectionKind(planned) === "signup";
  // A run of one profile that isn't the one in use names it; several are each named with their sites.
  const whose = !several && lead !== active ? profileName(lead) : null;
  const included = ($("yolo-include-done") as HTMLInputElement).checked;
  const leftOut = included ? 0 : done;
  const leftOutNote = (n: number) => (accounts
    ? tn(n, "{n} that is done or already has an account is left out.", "{n} that are done or already have an account are left out.")
    : tn(n, "{n} that is already done is left out.", "{n} that are already done are left out."));
  const parts = [
    several
      ? resume ? t("Continue the YOLO runs of {profiles} at the same time, with the {counts} sites they didn't get to?", { profiles: formatList(ticked.map(profileName)), counts: formatList(ticked.map((id) => formatNumber(countFor(id)))) })
      : !count ? (everything ? t("Every site in every section is done or has an account for these profiles. Include them to run them again.")
        : accounts ? t("Every site is done or has an account for these profiles. Include them to run them again.") : t("Every site is done for these profiles. Include them to run them again."))
      : [t("Run {list} at the same time?", { list: formatList(ticked.map((id, i) => t("{sites} for {profile}", { sites: i === 0 ? sites(countFor(id)) : formatNumber(countFor(id)), profile: profileName(id) }))) }), ...(leftOut ? [leftOutNote(leftOut)] : [])].join(" ")
    : resume ? (whose ? t("Continue this YOLO run for {profile} with the {sites} it didn't get to?", { profile: whose, sites: sites(count) }) : t("Continue this YOLO run with the {sites} it didn't get to?", { sites: sites(count) }))
    : !count ? (accounts
      ? whose ? t("All {sites} for {profile} are done or already have an account. Include them to run them again.", { sites: sites(total), profile: whose }) : t("All {sites} are done or already have an account. Include them to run them again.", { sites: sites(total) })
      : whose ? t("All {sites} for {profile} are already done. Include them to run them again.", { sites: sites(total), profile: whose }) : t("All {sites} are already done. Include them to run them again.", { sites: sites(total) }))
    : count < total ? `${whose ? t("Run {count} of the {sites} for {profile} {order}?", { count, sites: sites(total), profile: whose, order }) : t("Run {count} of the {sites} {order}?", { count, sites: sites(total), order })} ${leftOutNote(done)}`
    : whose ? t("Run all {sites} for {profile} {order}?", { sites: sites(count), profile: whose, order }) : t("Run all {sites} {order}?", { sites: sites(count), order }),
  ];
  // An Everything run: its sections in the order it runs them, and what it does to each kind of site.
  const sections = (plan.sections ?? []).map((s) => ({ ...s, n: s.count + (included ? s.done : 0) })).filter((s) => s.n);
  const other = sections.some((s) => s.section === "simple");
  if (sections.length > 1 && !several) {
    parts.push(t("In this order: {list}.", { list: formatList(sections.map(({ section, n }) => (section === "signup" && other ? tn(n, "{n} other sign-up", "{n} other sign-ups") : KIND_COUNTS[section](n)))) }));
  }
  if (plan.trialOnly) parts.push(t("Your free trial covers sign-ups and simple sign-ups, so this run takes only those. Prequalifications, hard pull applications and quotes need a plan."));
  // Hard pull's own run says first what it does: the user submits each application, never the app.
  if (planned === "hardpull") parts.unshift(t("OneProfile fills each application, and you submit each one yourself."));
  if (count) {
    const kinds = everything ? sections.map((s) => sectionKind(s.section)) : [sectionKind(planned)];
    if (!everything) parts.push(whatEach(kinds[0]!, test));
    else {
      if (kinds.includes("signup")) parts.push(whatEach("signup", test, KIND_ONE.signup));
      const rest = sections.filter((s) => sectionKind(s.section) !== "signup" && s.section !== "hardpull");
      if (rest.length) parts.push(whatEach(sectionKind(rest[0]!.section), test, formatList(rest.map((s) => KIND_ONE[s.section]))));
      if (kinds.includes("hardpull")) parts.push(whatEach("hardpull", test, KIND_ONE.hardpull));
    }
    if (kinds.includes("signup") && ticked.includes(active) && !profile?.hasAccountPassword) parts.push(t("You have no account password saved, so most will need you."));
    parts.push(t("If a site needs you, it goes under Needs you with the reason, and the next site starts."));
    if (several) {
      parts.push(t("Each profile runs on its own, with its own email's codes. On OneProfile Run, each is charged on its own. The same site never runs twice at once."));
      parts.push(ticked.includes(active) ? t("{profile}'s first site shows in the panel. The others run unseen beside it.", { profile: profileName(active) }) : t("They run unseen, beside the panel."));
    } else if (lead !== active) parts.push(t("Its sites run beside the panel, unseen, in its own browser storage."));
    else if (parallel > 1) parts.push(t("The first shows in the panel, and the others run unseen beside it. The same site never runs twice at once."));
    // Sites whose platform takes no more sign-ups yet (its codes, or its new accounts) run only if
    // it does before the run's other sites are through: a run never waits for a platform.
    const waiting = resume || several ? [] : plan.waiting ?? [];
    const allWait = waiting.reduce((n, w) => n + w.count, 0) === count;
    for (const { platform, count: n, until } of waiting) {
      parts.push(allWait
        ? tn(n, "{platform} allows no more sign-ups until about {time}, so this run leaves its {n} site for the next run.", "{platform} allows no more sign-ups until about {time}, so this run leaves its {n} sites for the next run.", { platform, time: timeOf(until) })
        : tn(n, "{platform} allows no more sign-ups until about {time}. Its {n} site runs if that comes before this run ends, and is left for the next run if not.", "{platform} allows no more sign-ups until about {time}. Its {n} sites run if that comes before this run ends, and are left for the next run if not.", { platform, time: timeOf(until) }));
    }
  }
  // The pick between the section shown and every section, each with its sites, for a new run.
  $("yolo-scope").hidden = resume || !picks;
  if (picks) {
    const sum = (p: YoloPlan) => p.count + p.done;
    // The tab's short name where it has one, so both pills share a line at the sidebar's width.
    const shown = picks.section.kind as SiteSection;
    $("yolo-scope-section-label").textContent = `${SHORT_TITLES[shown] ?? KIND_TITLES[shown]} · ${formatNumber(sum(picks.section))}`;
    $("yolo-scope-everything-label").textContent = `${t("Everything")} · ${formatNumber(sum(hardPullPicked() ? pickedOf(picks) : picks.everything))}`;
    ($("yolo-scope-everything") as HTMLInputElement).disabled = !sum(picks.everything) && !picks.everything.hardPull;
  }
  // Everything's Hard pull applications, left out unless picked: the lead profile's, with those done where they are included.
  const hard = !resume && everything ? picks?.everything.hardPull : undefined;
  $("yolo-hardpull").hidden = !hard || !(hard.count + hard.done);
  if (hard) {
    const n = hard.count + (included ? hard.done : 0);
    $("yolo-hardpull-label").textContent = tn(n, "Include the {n} Hard pull application, filled for you to submit", "Include the {n} Hard pull applications, each filled for you to submit");
  }
  const message = $("yolo-confirm-message");
  const [question, ...details] = parts;
  message.replaceChildren(h("span", { className: "yolo-question", textContent: question }), ...(details.length ? [h("span", { className: "yolo-details", textContent: details.join(" ") })] : []));
  if (test) message.append(h("strong", { className: "test-note", textContent: t("Test mode: every run stops before its final button, so nothing is submitted or created.") }));
  $("yolo-include").hidden = resume || !done;
  $("yolo-parallel-row").hidden = count < 2 || several;
  $("yolo-include-label").textContent = planned === "signup" || everything ? t("Include the {count} done or with an account", { count: done }) : t("Include the {count} already done", { count: done });
  renderProfilePicks();
  const go = $("yolo-go") as HTMLButtonElement;
  go.textContent = resume ? t("Continue {count}", { count }) : count === total && !several ? t("Run all {count}", { count }) : t("Run {count}", { count });
  go.disabled = !count;
  // What each of a new run's profiles is missing for its sites (profileCheck.ts): it advises, and Start stays as it is.
  profileCheck?.planned(resume || !count ? null : { scope: planned, includeDone: included, hardPull: everything && hardPullPicked(), profiles: ticked.filter((id) => countFor(id)) });
  const confirm = $("yolo-confirm");
  confirm.hidden = false;
  confirm.scrollIntoView({ block: "nearest" });
}

function closeConfirm(): void {
  plan = null;
  picks = null;
  newPlans = new Map();
  leftPlans = new Map();
  ticked = [];
  shares.clear();
  profileCheck?.planned(null);
  $("yolo-confirm").hidden = true;
}

async function startYolo(): Promise<void> {
  if (!plan) return;
  const { kind: planned, resume } = plan;
  const count = plannedCount();
  const includeDone = ($("yolo-include-done") as HTMLInputElement).checked && !resume;
  const hardPull = planned === EVERYTHING && !resume && hardPullPicked();
  const parts = pickedShares();
  const alone = parts.length === 1 && parts[0]!.profile === profileList.active;
  closeConfirm();
  try {
    if (resume) await api.resumeYolo(planned, parts);
    // The profile in use alone, as ever; another, or several at once, by their parts.
    else if (alone) await api.startYolo(planned, count, includeDone, parts[0]!.parallel, undefined, hardPull);
    else await api.startYolo(planned, parts[0]?.count ?? 0, includeDone, parts[0]?.parallel ?? 1, parts, hardPull);
  } catch (err) {
    addLog(cleanIpcError(err), true);
  }
}

/** A YOLO run's Stop after button's words and title: for its site, or the sites it runs at once. */
function stopWords(run: YoloRun | undefined, profiles = 1): [string, string] {
  const several = (run?.parallel ?? 1) > 1 || profiles > 1;
  if (run?.stopping) return several ? [t("Stopping after these sites"), t("The YOLO run ends once these sites' runs do")] : [t("Stopping after this site"), t("The YOLO run ends once this site's run does")];
  return several ? [t("Stop after these sites"), t("Lets the sites running finish, then ends the YOLO run")] : [t("Stop after this site"), t("Lets this site's run finish, then ends the YOLO run")];
}

/** The YOLO run of several profiles at once going on, or the last this session, as main last sent it. */
let group: YoloGroupView | null = null;
/** What the other profiles' sites running now are doing, by site (the same site never runs at once in two): their rows here aren't theirs. */
const elsewhere = new Map<string, { state: RunState; message: string }>();

/** A run going on: not ended, nor cut short by the app closing. */
function isGoing(run: YoloRun): boolean {
  return !run.endedAt && !run.interrupted;
}

/** Runs of several profiles that `group` isn't, by their start (YoloRun.group): each read from main once the card shows one of their parts. */
const pastGroups = new Map<string, YoloGroupView | null>();

/**
 * The YOLO run of several profiles the card shows: the one going on, or the one `own` (the profile
 * in use's run shown) is a part of; null otherwise. One before the latest is asked of main, and
 * shown once it has answered.
 */
function shownGroup(own: YoloRun | undefined): YoloGroupView | null {
  if (group && group.parts.length > 1 && group.parts.some((part) => isGoing(part.run))) return group;
  if (!own?.group) return null;
  if (group?.parts.some((part) => part.run.group === own.group)) return group;
  const past = pastGroups.get(own.group);
  if (past === undefined && own.endedAt) {
    pastGroups.set(own.group, null);
    void api.yoloGroup(own.kind).then((found) => {
      pastGroups.set(own.group!, found?.parts.some((part) => part.run.group === own.group) ? found : null);
      renderSites();
    }, () => undefined);
  }
  return past ?? null;
}

/** The profile's latest YOLO runs, from main, in place of any shown. */
function showRuns(runs: YoloRun[]): void {
  pass = null;
  for (const shown of Object.keys(yoloRuns) as SiteSection[]) delete yoloRuns[shown];
  for (const run of runs) {
    if (run.attended) pass = run;
    else yoloRuns[run.kind] = run;
  }
}

function onYolo(run: YoloRun): void {
  if (run.attended) pass = run;
  else yoloRuns[run.kind] = run;
  renderSites();
}

/** "3:04 PM", or "Oct 8, 3:04 PM" on another day. */
function timeOf(iso: string): string {
  const date = new Date(iso);
  const time = formatTime(date);
  return date.toDateString() === new Date().toDateString() ? time : t("{day}, {time}", { day: formatDate(date, { month: "short", day: "numeric" }), time });
}

/** "3:04 PM", or "Oct 8" on another day: a row's last run, short. */
function whenOf(iso: string): string {
  const date = new Date(iso);
  return date.toDateString() === new Date().toDateString() ? formatTime(date) : formatDate(date, { month: "short", day: "numeric" });
}

function durationOf(entry: YoloSite): string {
  if (!entry.startedAt || !entry.endedAt) return "";
  const seconds = Math.round((Date.parse(entry.endedAt) - Date.parse(entry.startedAt)) / 1000);
  return seconds < 60 ? t("{seconds} s", { seconds }) : t("{minutes} min {seconds} s", { minutes: Math.floor(seconds / 60), seconds: seconds % 60 });
}

/** "4:05": a wait's time left. */
function clockOf(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The wait before a YOLO run's next site, counting down: after a bot wall, or before its failed sites run once more. */
function renderWait(): void {
  // A run of several profiles: the first of its parts waiting, as Go on now ends each one's wait.
  const waiting = [...Object.values(yoloRuns), ...(pass ? [pass] : []), ...(group?.parts.map((part) => part.run) ?? [])].find((run) => isGoing(run) && run.waiting)?.waiting;
  $("yolo-wait").hidden = !waiting;
  if (!waiting) return;
  const left = Date.parse(waiting.until) - Date.now();
  $("yolo-wait-time").textContent = left <= 0 ? t("Next site starting.") : left > 60 * 60_000 ? t("Next site at {time}.", { time: timeOf(waiting.until) }) : t("Next site in {clock}.", { clock: clockOf(left) });
  $("yolo-wait-reason").textContent = localize(waiting.reason);
}

/** A queued site waiting for its platform to send codes again, while it still waits. */
function deferredOf(entry: YoloSite): YoloSite["deferred"] {
  return entry.state === "queued" && entry.deferred && Date.parse(entry.deferred.until) > Date.now() ? entry.deferred : undefined;
}

/**
 * The progress header of the YOLO run going on (null for none): sites done of all, the pace and
 * the time left at it (yoloProgress.ts), how many need the user or failed, and what each running
 * site is doing, by its latest status. Worked out from the run, so it is the same in every tab.
 */
function renderYoloProgress(run: YoloRun | null, owners?: ReadonlyMap<YoloSite, string>): void {
  const el = $("yolo-progress");
  el.hidden = !run?.sites.length;
  if (!run || el.hidden) return;
  const p = yoloProgress(run, Date.now());
  const pace = p.perMinute ? localize(rateText(p.perMinute)) : p.ended ? t("Working out the pace…") : t("Starting…");
  const left = p.leftMs !== null ? localize(leftText(p.leftMs)) : "";
  // An Everything run says which of its sections it is in; several profiles' parts, each in its own, don't.
  const where = p.section && !owners ? t("{section}, section {at} of {of}", { section: KIND_TITLES[p.section.section], at: p.section.at, of: p.section.of }) : "";
  const counts = [
    ...(p.needs ? [h("span", { className: "yp-needs", textContent: tn(p.needs, "{n} needs you", "{n} need you") })] : []),
    ...(p.failed ? [h("span", { className: "yp-failed", textContent: tn(p.failed, "{n} failed", "{n} failed") })] : []),
  ];
  const now = p.running.map((entry) => {
    // Another profile's site, in a run of several: what its own statuses say.
    const theirs = owners && owners.get(entry) !== profileList.active ? elsewhere.get(entry.id) : undefined;
    const live = owners && owners.get(entry) !== profileList.active ? theirs?.state : states.get(entry.id);
    const raw = owners && owners.get(entry) !== profileList.active ? theirs?.message : messages.get(entry.id);
    const said = raw === undefined ? undefined : localize(raw);
    const step = live === "needs-user" ? t("Needs you: {reason}", { reason: said ?? "" }) : said ?? t("Starting");
    const name = owners ? `${profileName(owners.get(entry)!)} · ${entry.name}` : entry.name;
    return h("li", { className: "yp-site" },
      h("span", { className: "site-name", textContent: name, title: name }),
      h("span", { className: live === "needs-user" ? "yp-step asks" : "yp-step", textContent: step, title: step }));
  });
  const signature = JSON.stringify([p.ended, p.total, where, pace, left, p.needs, p.failed, now.map((li) => li.textContent)]);
  if (el.dataset.signature === signature) return;
  el.dataset.signature = signature;
  el.replaceChildren(
    h("p", { className: "yp-head" },
      h("span", { className: "yp-count" }, ...tfn<Node>(p.total, "{ended} of {n} site", "{ended} of {n} sites", { ended: h("strong", { textContent: formatNumber(p.ended) }) })),
      h("span", { className: "yp-left", textContent: left })),
    meter(p.ended, p.total),
    ...(where ? [h("p", { className: "yp-section", textContent: where })] : []),
    h("p", { className: "yp-counts" }, ...[h("span", { className: "yp-pace", textContent: pace }), ...counts].flatMap((c, i) => [...(i ? [" · "] : []), c])),
    ...(now.length ? [h("ul", { className: "yp-now", ariaLabel: t("Running now") }, ...now)] : []),
  );
}

/**
 * The YOLO run the card shows: the one going on, or else the latest of the current section's last
 * one and the last Everything run, which ran its sites too, or else its pass over Needs you.
 */
function shownYolo(): YoloRun | undefined {
  const [own, everything] = [yoloRuns[section], yoloRuns[EVERYTHING]];
  const latest = own && everything ? (everything.startedAt > own.startedAt ? everything : own) : own ?? everything;
  const going = [...Object.values(yoloRuns), ...(pass ? [pass] : [])].find(isGoing);
  return going ?? latest ?? (pass?.kind === section ? pass : undefined);
}

/** A YOLO run's summary: when it started or ended, and how it left its sites (while it goes on, what the progress over it doesn't count). */
function summaryOf(run: YoloRun): string {
  const going = isGoing(run);
  const count = (state: YoloState) => run.sites.filter((s) => s.state === state).length;
  const began = run.retriedAt ? t("Failed sites retried {when}", { when: timeOf(run.retriedAt) }) : run.resumedAt ? t("Continued {when}", { when: timeOf(run.resumedAt) }) : t("Started {when}", { when: timeOf(run.startedAt) });
  // Ended by itself with sites left for the next run, their platform taking none now: finished, not
  // stopped, and its last line says how many it left and why, so they aren't counted as queued too.
  const leftFor = !going && !run.interrupted && run.leftFor?.length ? run.leftFor : null;
  const ended = going ? began
    : run.interrupted ? t("{began}; the app closed before it ended", { began })
    : count("queued") && !leftFor ? t("Stopped {when}", { when: timeOf(run.endedAt!) }) : t("Finished {when}", { when: timeOf(run.endedAt!) });
  // Queued sites waiting for their platform's codes or new accounts are counted as such, not as queued.
  const deferred = leftFor ? 0 : run.sites.filter((s) => deferredOf(s)).length;
  const counted = (state: YoloState) => (state === "queued" && leftFor ? 0 : count(state) - (state === "queued" ? deferred : 0));
  // While it goes on, the progress over it counts the running, done, needing and failed sites, and those left.
  const inProgress: readonly YoloState[] = going ? ["running", "done", "needs-user", "failed", "queued"] : [];
  const tally = (["running", "done", "needs-user", "failed", "skipped", "stopped", "queued"] as const)
    .filter((state) => counted(state) && !inProgress.includes(state))
    .map((state) => YOLO_TALLY[state](counted(state)));
  // Counted with the done ones too: the site has the account.
  const existed = run.sites.filter((s) => s.state === "done" && s.account === "existing").length;
  if (existed && !going) tally.push(tn(existed, "{n} account already existed", "{n} accounts already existed"));
  if (deferred) tally.push(tn(deferred, "{n} waiting for its platform", "{n} waiting for their platform"));
  if (run.skipped) tally.push(tn(run.skipped, "{n} skipped as done", "{n} skipped as done"));
  // Stopped by itself (the free trial's sign-ups used): why, after the tally.
  const summary = joinTally([ended, ...tally]);
  const left = count("queued");
  const why = !going && run.stoppedFor ? localize(run.stoppedFor)
    : leftFor ? leftFor.reduce((said, { cause, until }) => t("{said} {cause}, so its sites can run again from about {time}.", { said, cause: localize(cause), time: timeOf(until) }), tn(left, "The site left is for the next run.", "The {n} sites left are for the next run."))
    : "";
  return why ? t("{summary}. {why}", { summary, why }) : summary;
}

/** The sites `run` left under Needs you that still need the profile in use, by its ledger: Mark them done's. */
function stillNeeding(run: YoloRun): string[] {
  return run.sites.filter((s) => s.state === "needs-user" && needsYou(records.get(s.id))).map((s) => s.id);
}

/** A run's Mark them done, after its summary: asks to mark `ids` of `profile` done (renderMark), from the YOLO card. */
function markLink(profile: string, ids: string[], why: string): HTMLButtonElement {
  const n = ids.length;
  const link = h("button", { className: "link", type: "button", textContent: n === 1 ? t("Mark it done") : t("Mark them done"), disabled: !!why, title: why || tn(n, "Marks the {n} site it left under Needs you as done. YOLO runs will skip it.", "Marks the {n} sites it left under Needs you as done. YOLO runs will skip them.") });
  link.dataset.focus = `yolo-mark:${profile}`;
  link.addEventListener("click", () => askMark("yolo", profile, ids));
  return link;
}

function renderYolo(): void {
  const own = shownYolo();
  const together = shownGroup(own);
  $("yolo-card").hidden = !own && !together;
  if (!own && !together) {
    renderYoloProgress(null);
    renderParts(null);
    return renderMark("yolo");
  }
  // A run of several profiles: its title, Stop, wait and progress are all of theirs; its summary
  // and site list the profile in use's part, where it is one.
  const runs = together ? together.parts.map((part) => part.run) : [own!];
  const going = runs.some(isGoing);
  const mine = together ? together.parts.find((part) => part.profile === profileList.active)?.run : own;
  const lead = mine ?? runs[0]!;
  // Its profiles are its rows (renderParts): the title stays one line beside Stop.
  $("yolo-title").textContent = [lead.attended ? t("Needs you pass") : "YOLO", scopeTitle(lead.kind), ...(lead.test ? [t("test")] : [])].join(" · ");
  renderWait();
  const stop = $("yolo-stop") as HTMLButtonElement;
  stop.hidden = !going;
  stop.disabled = runs.every((run) => run.stopping || !isGoing(run));
  [stop.textContent, stop.title] = stopWords(runs.find((run) => isGoing(run)) ?? lead, runs.length);
  const why = whyNotRun(isBusy());
  const left = runs.reduce((n, run) => n + yoloLeft(run).length, 0);
  const resume = $("yolo-resume") as HTMLButtonElement;
  // A pass's sites are still under Needs you, to go through again.
  resume.hidden = going || !left || !!lead.attended || !mine;
  resume.disabled = !!why;
  resume.title = why || tn(left, "Runs the {n} site this YOLO run didn't get to", "Runs the {n} sites this YOLO run didn't get to");
  resume.textContent = t("Continue the {count} left", { count: left });
  renderLiveProgress();
  renderParts(together, why);
  // The profile in use's part, named where there are several; Mark them done once it has ended.
  const summary = $("yolo-summary");
  summary.hidden = !mine || (!!together && !going);
  const needing = mine && !isGoing(mine) && !mine.attended ? stillNeeding(mine) : [];
  summary.replaceChildren(...(mine ? [together ? t("{profile}: {summary}", { profile: profileName(profileList.active), summary: summaryOf(mine) }) : summaryOf(mine)] : []), ...(needing.length && !together ? [" · ", markLink(profileList.active, needing, why)] : []));
  renderMark("yolo");

  const run = mine;
  const row = (entry: YoloSite) => {
    const time = [entry.startedAt && timeOf(entry.startedAt), durationOf(entry), entry.retried && t("retried")].filter(Boolean).join(" · ");
    // A pass's site waiting on the user right now.
    const waiting = entry.state === "running" && states.get(entry.id) === "needs-user";
    const deferred = deferredOf(entry);
    // One it left under Needs you that the user has marked done since.
    const marked = entry.state === "needs-user" && !!records.get(entry.id)?.markedDone;
    const label = waiting ? t("Needs you") : marked ? t("Marked done") : entry.state === "needs-user" ? NEED_LABELS[entry.need ?? needOf(entry.reason)] : deferred ? t("Waiting")
      : entry.state === "done" && entry.account === "existing" ? t("Account exists") : YOLO_LABELS[entry.state];
    const children: Array<Node | string> = [
      h("span", { className: "site-name", textContent: entry.name, title: entry.name }),
      h("span", { className: `pill yolo-${waiting ? "needs-user" : marked ? "done" : entry.state}`, textContent: label }),
    ];
    const reason = localize(deferred?.reason ?? entry.reason);
    if (reason || time) children.push(h("p", { className: "yolo-reason" }, ...(time ? [h("time", { textContent: time })] : []), ...(time && reason ? [" · "] : []), reason));
    return h("li", { className: "yolo-site" }, ...children);
  };
  // Folded by default, as the site list shows each site's outcome too; a run of no sites has none to list.
  $("yolo-details").hidden = !run?.sites.length;
  $("yolo-details-summary").textContent = !run ? ""
    : together ? tn(run.sites.length, "The {n} site of {profile}", "All {n} sites of {profile}", { profile: profileName(profileList.active) })
    : tn(run.sites.length, "The {n} site", "All {n} sites");
  // In queue order: the sites that need you are listed by what for under Needs you. Made only
  // while unfolded: a run of every sign-up has a thousand and more.
  const details = $("yolo-details") as HTMLDetailsElement;
  $("yolo-sites").replaceChildren(...(details.open && run ? [h("ol", { className: "yolo-list" }, ...run.sites.map(row))] : []));
}

/**
 * The progress over the YOLO run the card shows while it goes on (renderYoloProgress): the profile
 * in use's, or every part's sites of a run of several profiles at once, each with its profile.
 */
function renderLiveProgress(): void {
  const own = shownYolo();
  const together = shownGroup(own);
  if (together?.parts.some((part) => isGoing(part.run))) {
    const owners = new Map<YoloSite, string>();
    const sitesOfAll = together.parts.flatMap((part) => part.run.sites.map((entry) => {
      owners.set(entry, part.profile);
      return entry;
    }));
    const lead = together.parts.find((part) => part.profile === profileList.active)?.run ?? together.parts[0]!.run;
    return renderYoloProgress({ ...lead, sites: sitesOfAll }, owners);
  }
  renderYoloProgress(own && isGoing(own) ? own : null);
}

/**
 * Each profile's part of the YOLO run of several at once the card shows (null for none): its name,
 * its sites ended of all over a meter while it goes on, or once it has ended, how it left them, and
 * for the sites it left under Needs you, Mark them done.
 */
function renderParts(together: YoloGroupView | null, why = ""): void {
  const list = $("yolo-parts");
  list.hidden = !together;
  if (!together) return void list.replaceChildren();
  list.replaceChildren(...together.parts.map(({ profile, name, run, needing: left }) => {
    const ended = run.sites.filter((s) => s.state !== "queued" && s.state !== "running").length;
    const going = isGoing(run);
    const count = (state: YoloState) => run.sites.filter((s) => s.state === state).length;
    const here = profile === profileList.active;
    const named = profileList.profiles.find((p) => p.id === profile)?.name ?? name;
    const label = here ? t("{profile} (in use)", { profile: named }) : named;
    // The profile in use's are those its ledger still has under Needs you; another's, as main read
    // its ledger, or before it has, its run's (main marks only those still needing it).
    const needing = going || run.attended ? [] : here ? stillNeeding(run) : left ?? run.sites.filter((s) => s.state === "needs-user").map((s) => s.id);
    const said = going
      ? joinTally([t("{count} at once", { count: run.parallel ?? 1 }), ...(count("needs-user") ? [YOLO_TALLY["needs-user"](count("needs-user"))] : []), ...(count("failed") ? [YOLO_TALLY.failed(count("failed"))] : [])])
      : summaryOf(run);
    return h("li", { className: "yolo-part" },
      h("p", { className: "yolo-part-head" },
        h("span", { className: "site-name", textContent: label, title: label }),
        h("span", { className: "yolo-part-count", textContent: t("{done} of {total}", { done: ended, total: run.sites.length }) })),
      ...(going ? [meter(ended, run.sites.length)] : []),
      h("p", { className: "yolo-reason" }, said, ...(needing.length ? [" · ", markLink(profile, needing, why)] : [])));
  }));
}

// The site panel: a header strip over it while it shows, and the overview in its place when not

let panel: PanelStatus = { siteId: null, open: false };

/** Tells main where the panel starts down the window: below the notice and the strip over it. */
function sendPanelTop(): void {
  if (panel.open) api.setPanelTop($("panel-head").getBoundingClientRect().bottom);
}

/** Shows a section's list, and with `show` only its sites that stand there. */
function showSites(next: SiteSection, show: Chip = chip): void {
  if (next !== section) {
    closeConfirm();
    closePass();
  }
  section = next;
  chip = show;
  renderSites();
}

/** The site, its state, what the run says, and what can be done about it: Continue where it waits, Stop while it runs. */
function renderPanel(): void {
  const head = $("panel-head");
  const site = sites.find((s) => s.id === panel.siteId);
  head.hidden = !panel.open || !site;
  // With no site page in the panel, the stage has the overview, or the owner's Admin view, the Offers board or Welcome offers while open.
  const admin = !!adminView?.isOpen();
  const offers = !admin && !!offersBoard?.isOpen();
  const welcome = !admin && !offers && !!welcomeList?.isOpen();
  $("overview").hidden = !head.hidden || admin || offers || welcome;
  $("admin").hidden = !head.hidden || !admin;
  $("offers").hidden = !head.hidden || !offers;
  $("welcome").hidden = !head.hidden || !welcome;
  if (!site) return;
  const { state, className, label } = siteState(site);
  const live = states.get(site.id);
  const running = live === "running" || live === "needs-user";
  const waiting = live === "needs-user";
  $("panel-name").textContent = site.name;
  $("panel-name").title = site.name;
  const pill = $("panel-state");
  pill.className = `pill ${className}`;
  pill.textContent = label;
  // The profile in use's run, whose site the panel holds; Stop after ends every profile's part.
  const yolo = [...Object.values(yoloRuns), ...(pass ? [pass] : [])].find(isGoing) ?? goingYolo();
  const profiles = group && group.parts.length > 1 && group.parts.some((part) => isGoing(part.run)) ? group.parts.length : 1;
  const at = yolo ? yolo.sites.findIndex((s) => s.id === site.id) : -1;
  const under = at !== -1 ? yolo?.sites[at]?.section : undefined;
  const place = yolo && at !== -1 ? [yolo.attended ? t("Needs you pass") : "YOLO", ...(under ? [KIND_TITLES[under]] : []), t("{done} of {total}", { done: at + 1, total: yolo.sites.length })].join(" · ")
    : testing === site.id ? t("Test run: stops before the final button") : "";
  $("panel-meta").textContent = [site.domain, place].filter(Boolean).join(" · ");
  for (const id of ["panel-reload", "panel-skip", "panel-continue"]) $(id).hidden = !waiting;
  $("panel-skip").title = skipTitle();
  $("panel-continue").title = t("Continues the run once you've done what it asks in the panel ({keys})", { keys: `${KEYS.mod}${KEYS.enter}` });
  const stopAfter = $("panel-yolo-stop") as HTMLButtonElement;
  stopAfter.hidden = !yolo;
  stopAfter.disabled = !!yolo?.stopping;
  [stopAfter.textContent, stopAfter.title] = stopWords(yolo, profiles);
  const stop = $("stop");
  stop.hidden = !running;
  stop.title = yolo ? t("Stops this site at once, and ends the YOLO run") : t("Stops this site at once");
  $("panel-close").hidden = running;
  // While it waits, what the run asks of the user; else its latest line, or how it last ended.
  const message = $("panel-message");
  const waits = platformWait(site.id);
  const text = localize(waits ?? messages.get(site.id) ?? records.get(site.id)?.reason ?? "");
  message.hidden = !text || (state === "idle" && !waits);
  message.textContent = text;
  message.title = text;
  message.classList.toggle("asks", waiting);
}

/** A section's tile on the overview: where its sites stand, what needs the user, and its last YOLO run. */
function overviewSection(section: SiteSection, why: string): HTMLElement {
  const list = sites.filter((s) => inSection(s, section));
  const counts = standings(list);
  const title = KIND_TITLES[section];
  const focusKey = (name: string) => `overview:${section}:${name}`;
  const action = (className: string, content: Array<Node | string>, name: string, onClick: () => void, title = "", disabled = false) => {
    const button = h("button", { className, type: "button", title, disabled }, ...content);
    button.dataset.focus = focusKey(name);
    button.addEventListener("click", onClick);
    return button;
  };

  // A part-to-whole bar, each part labelled in the legend under it, never by color alone.
  const parts: Array<[Standing, string]> = [["done", t("Done")], ["needs", t("Needs you")], ["failed", t("Failed")], ["other", t("Stopped")], ["skipped", t("Skipped")], ["not-run", t("Not run")]];
  const bar = h("div", { className: "ov-bar", role: "img" });
  bar.setAttribute("aria-label", parts.filter(([part]) => counts[part]).map(([part]) => STANDING_TALLY[part](counts[part])).join(", "));
  for (const [part] of parts) {
    if (!counts[part] || part === "not-run") continue;
    const segment = h("span", { className: `ov-part ${part}`, title: STANDING_TALLY[part](counts[part]) });
    segment.style.flexGrow = String(counts[part]);
    bar.append(segment);
  }
  if (counts["not-run"]) {
    const rest = h("span", { className: "ov-part not-run", title: STANDING_TALLY["not-run"](counts["not-run"]) });
    rest.style.flexGrow = String(counts["not-run"]);
    bar.append(rest);
  }
  const legend = h(
    "ul",
    { className: "ov-legend" },
    ...parts
      .filter(([part]) => (part !== "other" && part !== "skipped") || counts[part])
      .map(([part, name]) => {
        const label = [h("span", { className: `ov-swatch ${part}` }), h("span", { className: "ov-label", textContent: name }), h("span", { className: "ov-count", textContent: formatNumber(counts[part]) })];
        // Stopped sites have no chip of their own: they show under All.
        if (part === "other") return h("li", {}, h("span", { className: "ov-row" }, ...label));
        return h("li", {}, action("ov-row", label, part, () => focusList(section, part as Chip), t("Show the {section} sites under {standing} in the list", { section: title, standing: name })));
      }),
  );

  const note = SECTION_NOTES[section];
  const warning = SECTION_WARNINGS[section];
  const children: Array<Node | string> = [
    h("header", { className: "ov-head" }, h("h2", { textContent: title }), h("span", { className: "ov-total", textContent: tn(list.length, "{n} site", "{n} sites") })),
    ...(note ? [h("p", { className: "ov-note", textContent: t("{note}. They are under Sign-ups too.", { note }) })] : []),
    ...(warning ? [h("p", { className: "ov-note", textContent: warning })] : []),
    h("p", { className: "ov-hero" }, ...tf<Node>("{done} of {total} done", { done: h("strong", { textContent: formatNumber(counts.done) }), total: list.length })),
    bar,
    legend,
  ];

  // With more than one profile, how far each is: the one in use's as above, the others' from their ledgers.
  const marks = profileMarks();
  if (marks.length > 1) {
    const accounts = sectionKind(section) === "signup";
    children.push(h("ul", { className: "ov-profiles", ariaLabel: t("{section} by profile", { section: title }) }, ...marks.map((p) => {
      const n = list.filter((s) => madeOn(p.id, s.id)).length;
      return h("li", { title: accounts ? t("{profile}: {count} of the {total} {section} with an account", { profile: p.name, count: n, total: list.length, section: title }) : t("{profile}: {count} of the {total} {section} done", { profile: p.name, count: n, total: list.length, section: title }) },
        h("span", { className: "ov-profile-name" }, p.name, ...(p.active ? [h("span", { className: "ov-in-use", textContent: t("in use") })] : [])),
        meter(n, list.length),
        h("span", { className: "ov-count", textContent: accounts ? t("{count} with an account", { count: n }) : t("{count} done", { count: n }) }));
    })));
  }

  // What the user is needed for, as Needs you groups it.
  const needs = NEEDS.map((need): [Need, number] => [need, list.filter((s) => needsYou(records.get(s.id)) === need).length]).filter(([, n]) => n);
  if (needs.length) {
    const total = needs.reduce((n, [, count]) => n + count, 0);
    children.push(
      h(
        "div",
        { className: "ov-needs" },
        h("p", { className: "ov-needs-list" }, h("strong", { textContent: t("Needs you: ") }),
          // Each "label number" kept on one line: the list wraps only between them.
          ...needs.flatMap(([need, n], i) => [...(i ? [" · "] : []), h("span", { className: "ov-need", textContent: `${NEED_LABELS[need].toLowerCase()} ${formatNumber(n)}` })])),
        action("secondary", [t("Go through {count}", { count: total })], "pass", () => {
          showSites(section);
          void confirmPass(null);
        }, why || tn(total, "Runs it again. It stops where it needs you.", "Runs the {n} again, one at a time. Each stops where it needs you."), !!why),
      ),
    );
  }

  const run = yoloRuns[section];
  const actions: HTMLElement[] = [action("secondary yolo", ["YOLO"], "yolo", () => {
    showSites(section);
    void confirmYolo();
  }, why || RUN_ALL[section](list.length), !!why || !list.length)];
  if (run) {
    const going = !run.endedAt && !run.interrupted;
    const done = run.sites.filter((s) => s.state === "done").length;
    const left = yoloLeft(run).length;
    const total = run.sites.length;
    const tried = run.sites.filter((s) => s.state !== "queued").length;
    // One plain sentence, led by where the run stands; a run with no sites says nothing.
    const [lead, rest] = going ? [t("Running"), tn(total, "{tried} of {n} site tried, {done} done.", "{tried} of {n} sites tried, {done} done.", { tried, done })]
      : run.interrupted ? [t("Started {when}", { when: timeOf(run.resumedAt ?? run.startedAt) }), t("{done} of {total} done before the app closed.", { done, total })]
      // Ended by itself with sites left for the next run, their platform taking none now (YoloRun.leftFor): finished, not stopped.
      : [left && !run.leftFor ? t("Stopped {when}", { when: timeOf(run.endedAt!) }) : t("Finished {when}", { when: timeOf(run.endedAt!) }),
        !left ? t("{done} of {total} done.", { done, total }) : run.leftFor ? t("{done} of {total} done, {left} left for the next run.", { done, total, left }) : t("{done} of {total} done, {left} not run yet.", { done, total, left })];
    if (total) children.push(h("p", { className: "ov-yolo" }, h("strong", { textContent: run.test ? t("{status} (test): ", { status: lead }) : t("{status}: ", { status: lead }) }), rest));
    if (left && !going) {
      actions.push(action("secondary", [t("Continue the {count} left", { count: left })], "resume", () => {
        showSites(section);
        void confirmResume(run);
      }, why || tn(left, "Runs the {n} site this YOLO run didn't get to", "Runs the {n} sites this YOLO run didn't get to"), !!why));
    }
  }
  children.push(h("div", { className: "ov-actions" }, ...actions));
  return h("section", { className: "ov-section" }, ...children);
}

/** A thin part-to-whole bar: `n` of `total`, its number beside it in words. */
function meter(n: number, total: number): HTMLElement {
  const fill = h("span", { className: "meter-fill" });
  fill.style.width = `${total ? (n / total) * 100 : 0}%`;
  return h("span", { className: "meter", ariaHidden: "true" }, fill);
}

/**
 * Every category's sites, and how many each profile has an account on (or, for the
 * prequalifications, is done with), retail's kinds under one heading: a row shows its sites in
 * the list.
 */
function overviewCategories(): HTMLElement | null {
  const present = CATEGORY_ORDER.filter((c) => sites.some((s) => s.category === c));
  if (present.length < 2) return null;
  const marks = profileMarks();
  // Counted in one pass: each category's sites, its prequalifications, and each profile's.
  const tally = new Map<Category, { total: number; kinds: Map<SiteInfo["kind"], number>; by: Map<string, number> }>();
  for (const site of sites) {
    const entry = tally.get(site.category) ?? { total: 0, kinds: new Map<SiteInfo["kind"], number>(), by: new Map<string, number>() };
    entry.total++;
    entry.kinds.set(site.kind, (entry.kinds.get(site.kind) ?? 0) + 1);
    for (const p of marks) if (madeOn(p.id, site.id)) entry.by.set(p.id, (entry.by.get(p.id) ?? 0) + 1);
    tally.set(site.category, entry);
  }
  const count = (category: Category, profileId?: string) => (profileId ? tally.get(category)?.by.get(profileId) ?? 0 : tally.get(category)?.total ?? 0);
  const cells = (ofCategories: Category[]) => {
    const total = ofCategories.reduce((n, c) => n + count(c), 0);
    return [
      h("td", { className: "ov-num", textContent: formatNumber(total) }),
      ...marks.map((p) => {
        const n = ofCategories.reduce((sum, c) => sum + count(c, p.id), 0);
        return h("td", { className: "ov-progress", title: t("{profile}: {done} of {total}", { profile: p.name, done: n, total }) }, meter(n, total), h("span", { className: "ov-count", textContent: formatNumber(n) }));
      }),
    ];
  };
  const row = (category: Category, indent: boolean) => {
    const name = tr(CATEGORIES[category].name);
    // Shown in the section that has most of its sites: finance is the prequalifications' or Hard pull's.
    const kinds = tally.get(category)!.kinds;
    const [prequal, hardPull] = [kinds.get("prequal") ?? 0, kinds.get("hardpull") ?? 0];
    const section: SiteInfo["kind"] = (prequal + hardPull) * 2 > count(category) ? (hardPull > prequal ? "hardpull" : "prequal") : "signup";
    const show = h("button", { className: "ov-category", type: "button", textContent: name, title: t("Show the sites in {category} in the list", { category: name }) });
    show.dataset.focus = `overview:category:${category}`;
    show.addEventListener("click", () => focusList(section, "all", category));
    return h("tr", { className: indent ? "ov-member" : "" }, h("th", { scope: "row" }, show), ...cells([category]));
  };
  const body: HTMLElement[] = [];
  for (const group of [...new Set(present.map((c) => CATEGORIES[c].group))]) {
    const members = present.filter((c) => CATEGORIES[c].group === group);
    if (members.length === 1) {
      body.push(row(members[0]!, false));
      continue;
    }
    body.push(h("tr", { className: "ov-group" }, h("th", { scope: "rowgroup", textContent: tr(group) }), ...cells(members)), ...members.map((c) => row(c, true)));
  }
  return h(
    "section",
    { className: "ov-section ov-categories" },
    h("header", { className: "ov-head" }, h("h2", { textContent: t("By category") }), h("span", { className: "ov-total", textContent: tn(present.length, "{n} category", "{n} categories") })),
    h("p", { className: "ov-note", textContent: marks.length > 1
      ? t("Each category's sites, and how many each profile has an account on (for prequalifications: how many are done). Click a category to show its sites in the list.")
      : t("Each category's sites, and how many have an account (for prequalifications: how many are done). Click a category to show its sites in the list.") }),
    // Many profiles' columns scroll sideways inside the card, the categories' names kept in sight.
    h("div", { className: "ov-table-scroll" }, h("table", { className: "ov-table" },
      h("thead", {}, h("tr", {}, h("th", { scope: "col", textContent: t("Category") }), h("th", { scope: "col", className: "ov-num", textContent: t("Sites") }),
        ...marks.map((p) => h("th", { scope: "col", title: p.name }, p.name, ...(p.active && marks.length > 1 ? [h("span", { className: "ov-in-use", textContent: t("in use") })] : []))))),
      h("tbody", {}, ...body))),
  );
}

// The first-run guide: three short steps on the overview until hidden, its state on this computer (firstRun.ts)

let firstRun: FirstRunState = readFirstRun(localStorage);
/** The site whose test run (Api.testSite) goes on, or null. */
let testing: string | null = null;
/** Which of the suggested sites the guide offers for its test run (Another site moves on), and the sites a test didn't get through. */
let testPick = 0;
const testFailed = new Set<string>();
let testList: { key: string; list: SiteInfo[] } | null = null;
/** The Gmail card's guide and the Account card, once made (openApp): the steps open the one, the other brings the guide back. */
let gmailCard: { openGuide(): void; openConnect(): void } | null = null;
let accountCard: { render(): void } | null = null;

function saveFirstRun(change: Partial<FirstRunState>): void {
  firstRun = { ...firstRun, ...change };
  writeFirstRun(localStorage, firstRun);
}

/** Hides the guide, or brings it back (the Account card's Setup guide): the overview shows it, its heading taking the focus. */
function setGuideHidden(hidden: boolean): void {
  saveFirstRun({ dismissed: hidden });
  accountCard?.render();
  if (!hidden && panel.open) api.closePanel();
  renderSites();
  if (!hidden) {
    const title = document.getElementById("guide-title");
    title?.scrollIntoView({ block: "nearest" });
    title?.focus({ preventScroll: true });
  }
}

/** The Account card's way back to the guide, while it is hidden. */
function guideLink(): HTMLElement | null {
  if (!firstRun.dismissed) return null;
  const show = h("button", { className: "link", type: "button", textContent: t("Setup guide"), title: t("Shows the three first steps on the overview again") });
  show.addEventListener("click", () => setGuideHidden(false));
  return h("p", { className: "account-line account-guide" }, show);
}

/** The site the guide offers to test now: a simple sign-up not run yet, where there is one. */
function testSuggestion(): SiteInfo | undefined {
  const key = `${sites.length}:${sites[0]?.id}:${[...testFailed].join(",")}`;
  if (testList?.key !== key) testList = { key, list: testCandidates(sites, (id) => standingOf(id) === "not-run", testFailed).slice(0, 25) };
  return testList.list.length ? testList.list[testPick % testList.list.length] : undefined;
}

async function startTest(site: SiteInfo): Promise<void> {
  try {
    await api.testSite(site.id);
  } catch (err) {
    addLog(cleanIpcError(err), true);
  }
}

/**
 * The first-run guide, at the top of the overview until hidden: add a profile, connect Gmail
 * for codes, try a site as a test run. Each says done once it is, the next one's button the
 * primary one; with all done, Done hides it. The Account card brings it back.
 */
function overviewGuide(why: string): HTMLElement | null {
  if (firstRun.dismissed) return null;
  const done = stepsDone(firstRun, profileList.saved.length > 0 || !!profile);
  const next = currentStep(done);
  const count = FIRST_RUN_STEPS.filter((step) => done[step]).length;
  const button = (className: string, text: string, focus: string, onClick: () => void, title = "", disabled = false) => {
    const b = h("button", { className, type: "button", textContent: text, title, disabled });
    b.dataset.focus = `guide:${focus}`;
    b.addEventListener("click", onClick);
    return b;
  };
  const kind = (step: FirstRunStep) => (step === next ? "primary" : "secondary");
  const tested = firstRun.tested;
  const site = testing ? sites.find((s) => s.id === testing) : testSuggestion();
  const steps: Array<{ step: FirstRunStep; title: string; text: string; actions: HTMLElement[] }> = [
    {
      step: "profile",
      title: t("Add your profile"),
      text: done.profile ? (profile ? t("Saved: {name}. Every site is filled from it.", { name: `${profile.firstName} ${profile.lastName}` }) : t("Saved. Every site is filled from it."))
        : profileError ? localize(profileError) : MAC ? t("Every site is filled from it, and it stays encrypted on this Mac.") : t("Every site is filled from it, and it stays encrypted on this computer."),
      actions: done.profile ? [] : [button(kind("profile"), profileError ? t("Edit your profile") : t("Add your profile"), "profile", () => {
        openForm();
        document.querySelector<HTMLElement>("#profile-form input")?.focus();
      })],
    },
    {
      step: "gmail",
      title: t("Connect Gmail for codes"),
      text: done.gmail ? t("Connected. Sign-ups that email a code get it read from your inbox and typed in.")
        : t("Many sign-ups email you a code to finish. With Gmail connected, OneProfile finds the code and types it in. Setup takes about 10 minutes, once."),
      actions: done.gmail ? [] : [button(kind("gmail"), t("Set up Gmail"), "gmail", () => gmailCard?.openGuide())],
    },
    {
      step: "test",
      title: t("Try a test run"),
      text: done.test && tested ? t("{site}: {result}", { site: tested.name, result: localize(tested.message) })
        : testing && site ? t("Testing {site}: watch the page fill in. If it asks for you, do what it says and click Continue.", { site: site.name })
        : [
            ...(tested && !tested.passed ? [t("The test of {site} didn't get through: {reason}", { site: tested.name, reason: localize(tested.message) })] : []),
            site ? t("OneProfile fills {site} from your profile and stops before its final button, so nothing is sent or created.", { site: site.name }) : t("No sites to test yet."),
          ].join(" "),
      actions: done.test || testing || !site ? [] : [
        button(kind("test"), t("Test run · {site}", { site: nameParts(site.name)[0] }), "test", () => void startTest(site), why || t("Runs {site} as a test, stopping before its final button", { site: site.name }), !!why),
        button("link", t("Another site"), "test-other", () => {
          testPick++;
          renderSites();
        }, t("Offers another site to test")),
      ],
    },
  ];
  const all = count === FIRST_RUN_STEPS.length;
  const hide = button("link", all ? t("Done") : t("Hide"), "hide", () => setGuideHidden(true), t("Hides this guide: the Account card's Setup guide brings it back"));
  const section = h(
    "section",
    { className: "ov-section ov-guide" },
    h("header", { className: "ov-head" },
      h("h2", { id: "guide-title", tabIndex: -1, textContent: all ? t("You're set up") : t("Get started") }),
      h("span", { className: "ov-total", textContent: t("{done} of {total} done", { done: count, total: FIRST_RUN_STEPS.length }) }),
      hide),
    h("p", { className: "ov-note", textContent: all ? t("Run any site from the list, or a whole section with YOLO.") : t("Three short steps, then run any site from the list.") }),
    h("ol", { className: "fr-steps" }, ...steps.map(({ step, title, text, actions }, i) => h(
      "li",
      { className: `fr-step${done[step] ? " done" : ""}${step === next ? " current" : ""}` },
      h("span", { className: "fr-mark", ariaHidden: "true", textContent: done[step] ? "✓" : String(i + 1) }),
      h("div", { className: "fr-body" },
        h("h3", { className: "fr-title", textContent: title, ariaLabel: done[step] ? t("{step}: done", { step: title }) : title }),
        h("p", { className: "fr-text", textContent: text }),
        ...(actions.length ? [h("div", { className: "fr-actions" }, ...actions)] : [])),
    ))),
  );
  section.setAttribute("aria-labelledby", "guide-title");
  return section;
}

/** The overview, in the panel's place while it is closed: where every section stands, and what to do next. */
function renderOverview(): void {
  const overview = $("overview");
  if (overview.hidden) return;
  const why = whyNotRun(isBusy());
  const last = sites.find((s) => s.id === panel.siteId);
  const guide = overviewGuide(why);
  const intro: HTMLElement[] = guide ? [guide] : [];
  // The guide's first step says the same while it shows.
  if (!profile && !guide) {
    const add = h("button", { className: "primary", type: "button", textContent: profileError ? t("Edit your profile") : t("Add your profile") });
    add.dataset.focus = "overview:profile";
    add.addEventListener("click", () => {
      openForm();
      document.querySelector<HTMLElement>("#profile-form input")?.focus();
    });
    intro.push(h("div", { className: profileError ? "ov-callout ov-callout-error" : "ov-callout" }, h("p", { textContent: profileError ? localize(profileError) : MAC ? t("Add your profile first. Every site is filled from it, and it stays encrypted on this Mac.") : t("Add your profile first. Every site is filled from it, and it stays encrypted on this computer.") }), add));
  }
  if (profile && last) {
    const show = h("button", { className: "secondary", type: "button", textContent: t("Show page") });
    show.dataset.focus = "overview:show";
    show.addEventListener("click", () => api.openPanel());
    intro.push(h("div", { className: "ov-callout" }, h("p", {}, t("{site}'s page is still open behind this overview.", { site: last.name })), show));
  }
  const runner = overviewRunner();
  overview.replaceChildren(
    h("header", { className: "ov-title" }, h("h1", { textContent: t("Overview") }), h("p", { textContent: t("Run a site from the list and its page opens here. You can type into it at any time.") })),
    ...intro,
    ...(runner ? [runner] : []),
    // A card per section with sites, as its tab shows; Prequalification and Sign-ups always.
    h("div", { className: "ov-sections" }, ...SITE_SECTIONS.filter((k) => k === "prequal" || k === "signup" || sites.some((s) => inSection(s, k))).map((k) => overviewSection(k, why))),
    ...[overviewCategories()].filter((el): el is HTMLElement => !!el),
    // Each hint stays whole on its line: a narrow window wraps between hints, never inside one.
    h("p", { className: "ov-keys" }, ...[t("{keys} finds a site", { keys: `${KEYS.mod}F` }), t("↑ ↓ move through the list"), t("{key} runs the one selected", { key: KEYS.enter }), t("{keys} continues a run waiting on you", { keys: `${KEYS.mod}${KEYS.enter}` })].flatMap((hint, i) => [...(i ? [" · "] : []), h("span", { textContent: hint })])),
  );
}

// The background runner: a spool runner sharing this app's storage, which firstmate's builders feed

/** What the background runner was doing when last asked, or null while none runs. */
let runner: BackgroundView | null = null;
/** When its newest ended job ended, to tell when it has recorded more. */
let runnerLatest = "";

/** Asks main what the background runner is doing; once it has ended jobs since, the list's outcomes are read again. */
async function loadRunner(): Promise<void> {
  const next = await api.background().catch(() => null);
  const latest = next?.recent[0]?.endedAt ?? "";
  const ended = !!latest && latest !== runnerLatest && !!runnerLatest;
  runnerLatest = latest || runnerLatest;
  const changed = JSON.stringify(next) !== JSON.stringify(runner);
  runner = next;
  if (ended) await Promise.all([loadLedger(), loadProgress()]);
  if (changed) renderSites();
}

const RUNNER_STATES: Partial<Record<YoloState, string>> = { done: "done", "needs-user": "need you", failed: "failed", skipped: "skipped", stopped: "stopped" };

/** A site's name for the runner's lines, which name sites by id. */
function siteName(id: string): string {
  return sites.find((s) => s.id === id)?.name ?? id;
}

/** The background runner's card on the overview: what it does now, and how its last day's jobs ended. */
function overviewRunner(): HTMLElement | null {
  if (!runner) return null;
  const { paused, draining, running, queued, waiting, recent, today, mode } = runner;
  // The guard pauses it while this app is open, as both use the same browser storage.
  const byThisApp = !!paused && /says to wait/.test(paused);
  const [label, className] = draining ? ["Stopping", "yolo-stopped"] : paused ? ["Paused", "yolo-needs-user"] : running.length ? ["Running", "yolo-running"] : queued ? ["Waiting", "yolo-queued"] : ["Idle", "yolo-queued"];
  const names = (list: typeof running) => list.map((r) => `${siteName(r.site)}${profileList.profiles.length > 1 && r.profile ? ` (${r.profile})` : ""}`).join(", ");
  const now = [
    draining ? t("Stopping: the sites running end, and no new one starts.")
    : paused ? (byThisApp ? t("Paused while this app is open, because both use the same browser storage. No new site starts until you quit the app.") : `Paused: ${paused}.`)
    : running.length ? `Running ${running.length === 1 ? "1 site" : `${running.length} sites`}: ${names(running)}.`
    : queued ? "" : t("Nothing to run: it starts sites as builders send them."),
    ...(running.length && (paused || draining) ? [`${running.length === 1 ? "1 site is" : `${running.length} sites are`} finishing: ${names(running)}.`] : []),
    ...(queued ? [`${queued} ${queued === 1 ? "job waits" : "jobs wait"}${waiting && !paused ? ` (${waiting})` : ""}.`] : []),
  ].filter(Boolean).join(" ");
  const tally = (Object.keys(RUNNER_STATES) as YoloState[]).filter((state) => today[state]).map((state) => `${today[state]} ${RUNNER_STATES[state]}`);
  const children: Array<Node | string> = [
    h("header", { className: "ov-head" },
      h("h2", {}, "Background runner", h("span", { className: `pill ${className}`, textContent: label })),
      h("span", { className: "ov-total", textContent: mode === "test" ? t("Test runs") : t("Creates accounts") })),
    h("p", { className: "ov-runner-now", textContent: now }),
  ];
  if (recent.length) {
    children.push(
      h("p", { className: "ov-yolo" }, h("strong", { textContent: t("Last day: ") }), joinTally(tally) || t("nothing ended")),
      h("ol", { className: "yolo-list ov-runner-recent" }, ...recent.map((r) => h("li", { className: "yolo-site" },
        h("span", { className: "site-name", textContent: siteName(r.site), title: siteName(r.site) }),
        h("span", { className: `pill yolo-${r.state}`, textContent: YOLO_LABELS[r.state] }),
        h("p", { className: "yolo-reason", title: r.reason }, h("time", { textContent: r.endedAt ? timeOf(r.endedAt) : "" }), ...(profileList.profiles.length > 1 && r.profile ? [` · ${r.profile}`] : []), ...(r.reason ? [` · ${r.reason}`] : []))))),
    );
  }
  return h("section", { className: "ov-section ov-runner" }, ...children);
}

/** Shows those sites in the list, and puts the keyboard on its first one. */
function focusList(next: SiteSection, show: Chip, category: CategoryFilter = categoryFilter): void {
  if (category !== categoryFilter) {
    categoryFilter = category;
    folded[next].clear();
  }
  showSites(next, show);
  if (!siteList.focusFirst()) $("site-filter").focus();
}

// Keyboard: Cmd+F finds a site, the arrows move through the list, Enter runs the selected one

const MAC = navigator.userAgent.includes("Mac");
const KEYS = { mod: MAC ? "⌘" : "Ctrl+", enter: "↵" };

function initKeys(): void {
  $("keys").textContent = `${KEYS.mod}F`;
  $("site-filter").title = t("{find} finds a site. Up and down arrows move through the list. Enter runs the selected site. {resume} continues a run waiting on you. Esc closes a confirmation.", { find: `${KEYS.mod}F`, resume: `${KEYS.mod}Enter` });
  const filter = $("site-filter") as HTMLInputElement;
  const find = () => {
    filter.focus();
    filter.select();
  };
  // From the panel's page, main passes Cmd+F on (and Cmd+Enter straight to the run).
  api.onFind(find);
  document.addEventListener("keydown", (event) => {
    const mod = MAC ? event.metaKey : event.ctrlKey;
    if (mod && event.key.toLowerCase() === "f") {
      event.preventDefault();
      find();
    } else if (mod && event.key === "Enter" && [...states.values()].includes("needs-user")) {
      event.preventDefault();
      api.resume();
    } else if (event.key === "Escape" && (plan || passPlan)) {
      event.preventDefault();
      closeConfirm();
      closePass();
    }
  });
  filter.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "Enter") return;
    event.preventDefault();
    siteList.focusFirst();
  });
  // The section tabs, as tabs go: the arrows move between them.
  document.querySelector(".tabs")!.addEventListener("keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    if (key !== "ArrowLeft" && key !== "ArrowRight") return;
    event.preventDefault();
    const shown = SITE_SECTIONS.filter((k) => !$(`tab-${k}`).hidden);
    const at = shown.indexOf(section);
    showSites(shown[(at + (key === "ArrowRight" ? 1 : shown.length - 1)) % shown.length]!);
    $(`tab-${section}`).focus();
  });
}

/** The Activity lines shown until "Show all" is clicked (styles.css's .log:not(.all)), and kept at most. */
const LOG_SHOWN = 8;
const LOG_KEPT = 500;
/** What Activity says before anything has happened. */
const LOG_EMPTY = t("Nothing yet. What each run does is listed here as it goes.");
/** Where the Activity lines are kept for the sidebar's reload in another language (languagePicker), newest first. */
const LOG_KEY = "activity";

/** The Activity lines, as kept: a reload in another language shows them again, the main process's messages in it. */
function keptLog(): Array<{ at: string; message: string; failed: boolean }> {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(LOG_KEY) ?? "[]");
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
}

/** Newest first, the last few shown whole: no inner scroller cuts a line in half. The main process's messages are said in the app's language. */
function addLog(message: string, failed = false, at = new Date()): void {
  const log = $("log");
  log.querySelector(".log-empty")?.remove();
  log.prepend(h("li", { className: failed ? "failed" : "" }, h("time", { textContent: formatTime(at) }), h("span", { textContent: localize(message) })));
  while (log.childElementCount > LOG_KEPT) log.lastElementChild!.remove();
  renderLogMore();
  sessionStorage.setItem(LOG_KEY, JSON.stringify([{ at: at.toISOString(), message, failed }, ...keptLog()].slice(0, LOG_KEPT)));
}

/** The Activity lines from before the sidebar's reload, oldest first, as they were added: the problems among them, by message. */
function restoreLog(): Set<string> {
  const kept = keptLog();
  for (const { at, message, failed } of [...kept].reverse()) {
    const log = $("log");
    log.querySelector(".log-empty")?.remove();
    log.prepend(h("li", { className: failed ? "failed" : "" }, h("time", { textContent: formatTime(new Date(at)) }), h("span", { textContent: localize(message) })));
  }
  renderLogMore();
  return new Set(kept.filter((line) => line.failed).map((line) => line.message));
}

/** Empties the Activity log: what it said was of another profile's runs. */
function clearLog(): void {
  $("log").classList.remove("all");
  $("log").replaceChildren(h("li", { className: "log-empty", textContent: LOG_EMPTY }));
  sessionStorage.removeItem(LOG_KEY);
  renderLogMore();
}

function renderLogMore(): void {
  const log = $("log");
  const more = $("log-more");
  more.hidden = log.childElementCount <= LOG_SHOWN;
  more.textContent = log.classList.contains("all") ? t("Show fewer") : t("Show all {count}", { count: log.childElementCount });
}

function onStatus(status: RunStatus): void {
  // Another profile's part of a run of several at once: its site's row here isn't its, so only the
  // progress over the run says what it does, and the Activity log, with its profile's name.
  if (status.profile && status.profile !== profileList.active) {
    if (status.state === "running" || status.state === "needs-user") elsewhere.set(status.siteId, { state: status.state, message: status.message });
    else elsewhere.delete(status.siteId);
    addLog(`${profileName(status.profile)} · ${sites.find((s) => s.id === status.siteId)?.name ?? status.siteId}: ${localize(status.message)}`, status.state === "failed");
    renderYolo();
    return;
  }
  states.set(status.siteId, status.state);
  // A test run records nothing: once it ends, its row is as its last real run left it, and the guide says how it went.
  const tested = status.test ? testEnd(status.state) : null;
  if (status.test) {
    const ended = status.state !== "running" && status.state !== "needs-user";
    testing = ended ? null : status.siteId;
    if (ended) states.delete(status.siteId);
    if (tested) {
      const name = sites.find((s) => s.id === status.siteId)?.name ?? status.siteId;
      saveFirstRun({ tested: { site: status.siteId, name, message: status.message, passed: tested === "passed" } });
      if (tested === "failed") testFailed.add(status.siteId);
    }
  }
  // A run can save answers to the profile; show them once it's done.
  if (status.state !== "running" && status.state !== "needs-user" && ($("profile-form") as HTMLFormElement).hidden) {
    void readProfile().then(renderSummary);
  }
  messages.set(status.siteId, status.message);
  const site = sites.find((s) => s.id === status.siteId);
  addLog(status.test ? t("{site} (test): {message}", { site: site?.name ?? status.siteId, message: localize(status.message) }) : `${site?.name ?? status.siteId}: ${localize(status.message)}`, status.state === "failed");
  const waiting = status.state === "needs-user";
  // The site's tab shows its row, waiting there with the same controls.
  if (waiting && site && !inSection(site, section)) {
    section = site.kind;
    closeConfirm();
    closePass();
  }
  renderSites();
  if (waiting) revealSite(status.siteId);
}

/** The saved profile, read again; one that can't be read leaves the card saying why (profileError). */
async function readProfile(): Promise<void> {
  try {
    profile = await api.getProfile();
    profileError = "";
  } catch (err) {
    profile = null;
    profileError = cleanIpcError(err);
  }
}

/**
 * A call the sidebar can start without: what went wrong goes to Activity and `fallback` stands in,
 * so one record that can't be read never leaves the whole sidebar blank.
 */
async function orElse<T>(call: Promise<T>, fallback: T, what: string): Promise<T> {
  try {
    return await call;
  } catch (err) {
    addLog(t("{what} couldn't be loaded: {problem}", { what, problem: cleanIpcError(err) }), true);
    return fallback;
  }
}

// What goes wrong in the sidebar itself is said in Activity, not lost in the console.
window.addEventListener("error", (event) => addLog(t("Something went wrong in the sidebar: {problem}", { problem: event.message }), true));
window.addEventListener("unhandledrejection", (event) => addLog(t("Something went wrong in the sidebar: {problem}", { problem: cleanIpcError(event.reason) }), true));

/** Whether scrollbars are drawn over the page, taking no room (macOS), for the sidebar's padding (styles.css). */
function markOverlayScrollbars(): void {
  const probe = h("div", {});
  probe.style.cssText = "position:absolute;top:-200px;width:100px;height:100px;overflow:scroll";
  document.body.append(probe);
  document.body.classList.toggle("overlay-scrollbars", probe.offsetWidth === probe.clientWidth);
  probe.remove();
}

/** The app, once the gate opens (gate.ts): until then the main process answers it nothing of an account. */
async function openApp(): Promise<void> {
  $("profile-edit").addEventListener("click", () => openForm());
  $("profile-questions").addEventListener("click", () => openForm("site-questions"));
  // A run added a site question, or the site turned a saved answer down.
  api.onProfile((view) => {
    profile = view;
    if (($("profile-form") as HTMLFormElement).hidden) renderSummary();
    renderNeeds();
  });
  $("panel-continue").addEventListener("click", () => api.resume());
  $("panel-skip").addEventListener("click", () => api.skip());
  $("panel-reload").addEventListener("click", () => api.reload());
  $("panel-close").addEventListener("click", () => api.closePanel());
  $("panel-yolo-stop").addEventListener("click", () => api.stopYolo());
  $("pass-cancel").addEventListener("click", closePass);
  $("pass-go").addEventListener("click", () => void startPass());
  $("yolo-wait-end").addEventListener("click", () => api.endYoloWait());
  // The waits' countdown, and the time left at the run's pace, as the clock moves.
  setInterval(() => {
    renderWait();
    renderLiveProgress();
  }, 1000);
  $("stop").addEventListener("click", () => api.cancel());
  $("yolo").addEventListener("click", () => void confirmYolo());
  $("yolo-cancel").addEventListener("click", closeConfirm);
  $("yolo-go").addEventListener("click", () => void startYolo());
  $("yolo-stop").addEventListener("click", () => api.stopYolo());
  $("yolo-resume").addEventListener("click", () => {
    const run = shownYolo();
    if (run) void confirmResume(run);
  });
  for (const id of ["yolo-scope-section", "yolo-scope-everything"]) $(id).addEventListener("change", pickScope);
  $("yolo-include-done").addEventListener("change", renderConfirm);
  $("yolo-include-hardpull").addEventListener("change", pickScope);
  $("yolo-parallel").addEventListener("change", renderConfirm);
  $("yolo-details").addEventListener("toggle", renderYolo);
  $("needs-marked").addEventListener("toggle", renderNeeds);
  for (const tab of SITE_SECTIONS) $(`tab-${tab}`).addEventListener("click", () => showSites(tab));
  $("chips").append(
    ...CHIPS.map(([value, label]) => {
      const button = h("button", { className: "chip", type: "button" }, h("span", { className: "chip-count" }), h("span", { className: "chip-label", textContent: label }));
      button.dataset.chip = value;
      button.addEventListener("click", () => showSites(section, value));
      return button;
    }),
  );
  $("site-filter").addEventListener("input", renderSites);
  $("show-finished").addEventListener("change", (event) => {
    showFinished = (event.target as HTMLInputElement).checked;
    renderSites();
  });
  $("category-chips").addEventListener("scroll", fadeQuickChips, { passive: true });
  // One row of quick filters, scrolled sideways by a mouse's wheel too.
  $("category-chips").addEventListener("wheel", (event) => {
    const row = event.currentTarget as HTMLElement;
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX) || row.scrollWidth <= row.clientWidth) return;
    event.preventDefault();
    row.scrollLeft += event.deltaY;
  }, { passive: false });
  $("site-category").addEventListener("change", (event) => {
    categoryFilter = (event.target as HTMLSelectElement).value as CategoryFilter;
    renderSites();
  });
  $("site-accounts").addEventListener("change", (event) => {
    accountFilter = (event.target as HTMLSelectElement).value;
    renderSites();
  });
  // Focus the user moves elsewhere is theirs: nothing is given back later.
  document.addEventListener("focusin", (event) => {
    if ((event.target as HTMLElement).dataset.focus !== pendingFocus) pendingFocus = null;
  });
  initKeys();
  const theme = $("theme") as HTMLSelectElement;
  theme.addEventListener("change", () => void api.setTheme(theme.value as Theme));
  theme.after(languagePicker(api, "theme language"));
  $("log").append(h("li", { className: "log-empty", textContent: LOG_EMPTY }));
  const restored = restoreLog();
  $("log-more").addEventListener("click", () => {
    $("log").classList.toggle("all");
    renderLogMore();
  });
  api.onStatus(onStatus);
  api.onYolo(onYolo);
  api.onYoloGroup((next) => {
    group = next;
    renderSites();
  });
  api.onLedger((siteId, record) => {
    records.set(siteId, record);
    renderSites();
  });
  // Another profile's outcomes, as its part of a run of several at once records them: its marks on
  // the rows read again, at most every few seconds, as its ledger is read from disk for them.
  let othersRead: ReturnType<typeof setTimeout> | undefined;
  api.onOthersLedger(() => {
    othersRead ??= setTimeout(() => {
      othersRead = undefined;
      void loadProgress().then(renderSites).catch(() => undefined);
    }, 5000);
  });
  api.onPanel((next) => {
    panel = next;
    renderSites();
  });
  // The panel starts below the strip over it, however tall a hand-off's message makes it.
  new ResizeObserver(sendPanelTop).observe($("panel-head"));
  const overview = initOverview(api, h, $("overview-card"));
  const runsPanel = initRuns(api, h, $("runs-card"));
  const problems = initSiteProblems(api, h, $("problems-card"), () => adminView?.render());
  const customers = initCustomers(api, h, $("customers-card"), (to, email) => adminView?.go(to, email), cleanIpcError);
  const testers = initTesters(api, h, $("testers-card"), cleanIpcError, () => adminView?.render());
  const business = initBusiness(api, h, $("business-card"), cleanIpcError, () => adminView?.render());
  const promotions = initPromotions(api, h, $("promotions-card"), cleanIpcError, () => adminView?.render());
  const requests = initSiteRequests(api, h, $("requests-card"), cleanIpcError, () => adminView?.render());
  const reports = initReports(api, h, $("reports-card"), cleanIpcError, () => adminView?.render());
  suggest = initSuggestSite(api, h, $("suggest-site"), $("suggest-open") as HTMLButtonElement, cleanIpcError, () => renderSites());
  adminView = initAdmin(h, $("admin"), $("admin-open") as HTMLButtonElement, [overview.panel, runsPanel.panel, problems.panel, customers.panel, testers.panel, business.panel, promotions.panel, requests.panel, reports.panel], {
    // A run's page holds the panel until the run ends; any other the panel hides, as Close does.
    why: () => {
      const live = panel.siteId ? states.get(panel.siteId) : undefined;
      return panel.open && (live === "running" || live === "needs-user") ? t("Opens once the run in the site panel ends") : "";
    },
    freeStage: () => {
      if (panel.open) api.closePanel();
      offersBoard?.close();
      welcomeList?.close();
    },
    changed: () => renderSites(),
  });
  // The Offers board takes the stage as the Admin view does: one of them at a time, and neither while a run holds the panel.
  offersBoard = initOffers(api, h, $("offers"), $("offers-bar"), {
    sites: () => sites,
    record: (id) => records.get(id),
    hasProfile: () => !!profile,
    section: () => section,
    state: (site) => siteState(site),
    why: () => {
      const live = panel.siteId ? states.get(panel.siteId) : undefined;
      return panel.open && (live === "running" || live === "needs-user") ? t("Opens once the run in the site panel ends") : "";
    },
    freeStage: () => {
      if (panel.open) api.closePanel();
      adminView?.close();
      welcomeList?.close();
    },
    changed: () => renderSites(),
  });
  // Welcome offers takes the stage the same way.
  welcomeList = initWelcomeOffers(api, h, $("welcome"), $("welcome-bar"), {
    section: () => section,
    hasProfile: () => !!profile,
    why: () => {
      const live = panel.siteId ? states.get(panel.siteId) : undefined;
      return panel.open && (live === "running" || live === "needs-user") ? t("Opens once the run in the site panel ends") : "";
    },
    freeStage: () => {
      if (panel.open) api.closePanel();
      adminView?.close();
      offersBoard?.close();
    },
    changed: () => renderSites(),
    connectGmail: () => gmailCard?.openConnect(),
    cleanError: cleanIpcError,
    timeOf,
  });
  accountCard = initAccount(api, h, $("account-card"), cleanIpcError, (plan) => {
    overview.show(plan);
    runsPanel.show(plan);
    problems.show(plan);
    customers.show(plan);
    testers.show(plan);
    business.show(plan);
    promotions.show(plan);
    requests.show(plan);
    reports.show(plan);
    suggest?.show(plan);
    adminView?.show(plan);
  }, guideLink);
  initSession(api, h, $("session-screen"), cleanIpcError, report.open);
  const gmail = initGmail(api, h, $("gmail-card"), cleanIpcError);
  gmailCard = gmail;
  const inbox = initInboxCleanup(api, h, $("inbox-card"), { cleanError: cleanIpcError, timeOf, log: addLog });
  // Connected once is the guide's step done, though Google ends the connection after 7 days.
  const noteGmail = (status: GmailStatus) => {
    if (!status.connected || firstRun.gmailConnected) return;
    saveFirstRun({ gmailConnected: true });
    renderSites();
  };
  api.onGmail(noteGmail);
  void api.getGmail().then(noteGmail, () => undefined);
  healthCard = initHealth(api, h, $("health-card"), {
    mac: MAC,
    cleanError: cleanIpcError,
    why: () => (!profile ? t("Add your profile to run sites.") : siteBusy() ? t("A site is running. Wait for it to end, or stop it.") : ""),
    timeOf,
    log: addLog,
    changed: () => renderSites(),
  });
  initUpdates(api, $("update"), { cleanError: cleanIpcError, log: addLog });
  // A save that failed or a record that couldn't be read, before the sidebar loaded and as it goes.
  api.onWarning((message) => addLog(message, true));
  // Those the Activity log kept over a reload are there already.
  for (const message of await orElse(api.warnings(), [], t("The app's warnings"))) if (!restored.has(message)) addLog(message, true);
  let current: RunStatus | null;
  let ledger: Record<string, SiteRecord>;
  let runs: YoloRun[];
  let profiles: ProfilesView;
  [profiles, , sites, sitesSource, runs, ledger, theme.value, current, panel, maxParallel] = await Promise.all([
    api.getProfiles(), readProfile(), orElse(api.listSites(), [], t("The sites")), orElse(api.sitesStatus(), sitesSource, t("Where the sites come from")), orElse(api.lastYoloRuns(), [], t("The last YOLO runs")),
    orElse(api.siteLedger(), {}, t("The sites' outcomes")), orElse(api.getTheme(), "system", t("The theme")), orElse(api.currentRun(), null, t("The run going on")), orElse(api.panel(), panel, t("The panel")),
    orElse(api.maxParallel(), maxParallel, t("How many sites this computer runs at once")),
  ]);
  renderParallelChoices();
  records = new Map(Object.entries(ledger));
  indexSites();
  // A customer build's catalog, as it loads, changes or can no longer be used: the list as it is now.
  api.onSites((view) => {
    sitesSource = view;
    void orElse(api.listSites(), [], t("The sites")).then((list) => {
      sites = list;
      indexSites();
      renderSites();
    });
  });
  profileList = profiles;
  await orElse(loadProgress(), undefined, t("The other profiles' progress"));
  // A command-line run or the background runner may have recorded outcomes meanwhile, of this
  // profile or another: read again as the window comes to the front, and while the runner works.
  window.addEventListener("focus", () => void Promise.all([loadLedger(), loadProgress()]).then(renderSites).catch(() => undefined));
  await loadRunner();
  setInterval(() => {
    if (document.visibilityState === "visible") void loadRunner();
  }, 10_000);
  showRuns(runs);
  group = await orElse(api.yoloGroup(), null, t("The YOLO run of several profiles"));
  profileLimit = await orElse(api.profileLimit(), NO_PROFILE_LIMIT, t("Your plan's limit on profiles"));
  api.onProfileLimit((limit) => {
    profileLimit = limit;
    switcher?.render();
    renderFormLimit?.();
  });
  const changed = async (view: ProfilesView) => {
    profileList = view;
    await Promise.all([loadProgress(), gmail.reload()]);
    renderSites();
  };
  const switched = async () => {
    // Nothing of the last profile stays: its runs' states and lines, its outcomes, YOLO runs and Gmail.
    closeConfirm();
    closePass();
    states.clear();
    messages.clear();
    clearLog();
    let ledger: Record<string, SiteRecord>;
    let runs: YoloRun[];
    [, ledger, runs, panel] = await Promise.all([readProfile(), orElse(api.siteLedger(), {}, t("The sites' outcomes")), orElse(api.lastYoloRuns(), [], t("The last YOLO runs")), api.panel(), gmail.refresh(), inbox.refresh(), welcomeList?.refresh()]);
    records = new Map(Object.entries(ledger));
    showRuns(runs);
    elsewhere.clear();
    closeMark();
    pastGroups.clear();
    group = await orElse(api.yoloGroup(), null, t("The YOLO run of several profiles"));
    renderSummary();
    renderSites();
  };
  // A sync changed the profile in use's values or outcomes, not which profile: they are read again,
  // its runs, their lines and the Activity log left as they are.
  const reloaded = async () => {
    let ledger: Record<string, SiteRecord>;
    [, ledger] = await Promise.all([readProfile(), orElse(api.siteLedger(), {}, t("The sites' outcomes"))]);
    records = new Map(Object.entries(ledger));
    renderSummary();
    renderSites();
  };
  switcher = initProfiles(api, h, $("profile-card"), profiles, {
    cleanError: cleanIpcError,
    limit: () => profileLimit,
    refreshLimit: () => void api.refreshProfileLimit().catch(() => undefined),
    changed,
    why: () => (isBusy() ? t("A site is running. Wait for it to end, or stop it, to change profiles.") : ""),
    switched,
    reloaded,
    log: addLog,
  });
  profileCheck = initProfileCheck(api, h, {
    confirm: $("yolo-profile-check"),
    card: $("profile-check"),
    form: $("profile-form") as HTMLFormElement,
    label: (field) => SECTIONS.flatMap((s) => s.fields).find((spec) => spec.key === field)?.label,
    active: () => profileList.active,
    name: profileName,
    edit: () => openForm(),
    // As the profile menu switches: everything shown of the last profile goes before the editor opens on this one.
    use: async (id) => {
      try {
        const view = await api.switchProfile(id);
        switcher?.update(view);
        await switched();
        await changed(view);
        addLog(t("Now using the profile \"{profile}\".", { profile: profileName(id) }));
        return true;
      } catch (err) {
        addLog(cleanIpcError(err), true);
        return false;
      }
    },
  });
  profileCheck.refresh();
  // A backup's sync changed the profiles: the other computer's changes, a profile it added or deleted.
  api.onProfilesSynced((view, reload) => void switcher?.synced(view, reload));
  api.onBackupNotice((message, failed) => addLog(message, failed));
  // A scheduled run changed the profile in use, between its YOLO runs, the editor closed.
  api.onProfilesSwitched((view) => {
    switcher?.update(view);
    void (async () => {
      await switched();
      await changed(view);
      const name = view.profiles.find((p) => p.id === view.active)?.name;
      if (name) addLog(t("The scheduled run switched to the profile {profile}.", { profile: name }));
    })();
  });
  initSchedule(api, h, $("schedule-card"), {
    cleanError: cleanIpcError,
    profiles: () => profileList,
    sections: () => SITE_SECTIONS.filter((s) => !$(`tab-${s}`).hidden),
    section: () => section,
    title: (s) => KIND_TITLES[s],
    timeOf,
    log: addLog,
    maxParallel: () => maxParallel,
  });
  initPhone(api, h, $("phone-card"), { cleanError: cleanIpcError, log: addLog });
  renderSummary();
  // A run going on as the sidebar loads (it was reloaded): its banner and Stop show again.
  if (current) onStatus(current);
  else renderSites();
  whatsNew.appOpened();
}

// The sign-in screen first: the app behind it loads once an account may use it. The notice over
// both. Update required covers them too: a version the backend no longer serves can't sign in, but
// can update. Report a problem opens over any of them.
translatePage(document.body);
markOverlayScrollbars();
const report = initReport(api, h, $("report") as HTMLDialogElement, cleanIpcError);
$("report-open").addEventListener("click", (event) => report.open(event.currentTarget as HTMLElement));
initNotice(api, $("notice"), localStorage, sendPanelTop);
initUpdateRequired(api, h, $("update-screen") as HTMLDialogElement, cleanIpcError, report.open);
const whatsNew = initWhatsNew(api, h, $("whats-new") as HTMLDialogElement, $("about"), $("update-screen") as HTMLDialogElement);
initGate(api, h, $("gate"), cleanIpcError, () => void openApp(), report.open);
