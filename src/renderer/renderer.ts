import { JOB_CATEGORIES, NEEDS, needOf, needsYou, type Api, type Need, type ProfileInput, type ProfileView, type RunState, type RunStatus, type SavedAnswer, type SiteInfo, type SiteRecord, type Theme, type YoloPlan, type YoloRun, type YoloSite, type YoloState, yoloLeft } from "../shared/types";
import { initGmail } from "./gmail";

declare global {
  interface Window {
    api: Api;
  }
}

const api = window.api;

const STATE_LABELS: Record<RunState, string> = {
  idle: "Not run",
  running: "Running",
  "needs-user": "Needs you",
  parked: "Needs you",
  "ready-to-submit": "Ready to submit",
  results: "Results shown",
  submitted: "Submitted",
  stopped: "Stopped",
  failed: "Failed",
  cancelled: "Stopped",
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
};

const YES_NO: Array<[string, string]> = [["yes", "Yes"], ["no", "No"]];
/** For optional questions: "Not set" leaves them to you on the site. */
const MAYBE_YES_NO: Array<[string, string]> = [["", "Not set"], ...YES_NO];

const SECTIONS: Array<{ title: string; fields: FieldSpec[] }> = [
  {
    title: "About you",
    fields: [
      { key: "firstName", label: "First name", autocomplete: "given-name" },
      { key: "middleName", label: "Middle name (optional)", autocomplete: "additional-name" },
      { key: "lastName", label: "Last name", wide: true, autocomplete: "family-name" },
      { key: "dateOfBirth", label: "Date of birth", type: "date" },
      { key: "ssn", label: "SSN", type: "password", autocomplete: "off" },
      { key: "email", label: "Email", type: "email", wide: true, autocomplete: "email" },
      { key: "username", label: "Username (optional)", wide: true, autocomplete: "username", hint: "Some sites ask you to choose one when you sign up. Leave it empty to choose it on each site." },
      { key: "phone", label: "Phone", type: "tel", wide: true, autocomplete: "tel" },
      { key: "phoneType", label: "Phone type", wide: true, radios: [["mobile", "Mobile"], ["home", "Home"], ["work", "Work"]] },
      { key: "accountPassword", label: "Password for sites that need an account (optional, 8+ characters)", type: "password", wide: true, autocomplete: "new-password" },
    ],
  },
  {
    title: "Home",
    fields: [
      { key: "addressLine1", label: "Street address", wide: true, autocomplete: "address-line1" },
      { key: "addressLine2", label: "Apt, suite (optional)", wide: true, autocomplete: "address-line2" },
      { key: "city", label: "City", autocomplete: "address-level2" },
      { key: "state", label: "State", placeholder: "e.g. WA", autocomplete: "address-level1" },
      { key: "zip", label: "ZIP", autocomplete: "postal-code" },
      { key: "housingStatus", label: "Housing", options: [["rent", "Rent"], ["own", "Own"], ["other", "Other"]] },
      { key: "monthlyHousingPayment", label: "Monthly rent or mortgage ($)", type: "number", wide: true },
    ],
  },
  {
    title: "Work and money",
    fields: [
      {
        key: "employmentStatus",
        label: "Employment",
        options: [
          ["employed", "Employed"],
          ["self-employed", "Self-employed"],
          ["unemployed", "Unemployed"],
          ["retired", "Retired"],
          ["student", "Student"],
          ["other", "Other"],
        ],
      },
      { key: "occupation", label: "Occupation", placeholder: "e.g. Teacher" },
      {
        key: "employmentLength",
        label: "Time with current employer",
        wide: true,
        options: [["", "Not set"], ["under-1", "Less than 1 year"], ["1-2", "1-2 years"], ["2-5", "2-5 years"], ["5-plus", "5+ years"]],
      },
      {
        key: "education",
        label: "Highest level of education",
        wide: true,
        options: [
          ["", "Prefer not to say"],
          ["less-than-high-school", "Less than a high school diploma"],
          ["high-school", "High school diploma or GED"],
          ["some-college", "Some college or associate degree"],
          ["bachelors", "Bachelor's degree"],
          ["graduate", "Advanced/Graduate degree"],
        ],
      },
      { key: "annualIncome", label: "Income before tax ($)", type: "number" },
      { key: "netAnnualIncome", label: "After tax ($, optional)", type: "number" },
      { key: "benefitIncome", label: "Income mainly from disability, retirement or Social Security?", wide: true, radios: YES_NO },
      {
        key: "bankAccounts",
        label: "Bank accounts",
        wide: true,
        radios: [["checking-and-savings", "Checking & savings"], ["checking", "Checking only"], ["savings", "Savings only"], ["none", "None"]],
      },
      { key: "cashAdvance", label: "Plan to use the card for cash advances?", wide: true, radios: YES_NO },
    ],
  },
  {
    title: "Citizenship and language",
    fields: [
      { key: "usCitizen", label: "U.S. citizen?", wide: true, radios: YES_NO },
      { key: "otherCitizenship", label: "Citizenship in another country?", wide: true, radios: YES_NO },
      { key: "preferredLanguage", label: "Preferred language", wide: true, radios: [["english", "English"], ["spanish", "Spanish"]] },
    ],
  },
  {
    title: "More answers (optional: sites ask you these when not set)",
    fields: [
      {
        key: "namePrefix",
        label: "Title",
        options: [["", "Not set"], ["mr", "Mr."], ["ms", "Ms."], ["mrs", "Mrs."], ["miss", "Miss"], ["mx", "Mx."], ["dr", "Dr."], ["none", "No title"]],
      },
      {
        key: "gender",
        label: "Gender",
        options: [["", "Not set"], ["female", "Female"], ["male", "Male"], ["non-binary", "Non-binary"], ["prefer-not", "Prefer not to say"]],
      },
      { key: "monthlyExpenses", label: "Other monthly bills ($)", type: "number" },
      { key: "jobCategory", label: "Job category", wide: true, options: [["", "Not set"], ...JOB_CATEGORIES.map((c): [string, string] => [c, c])] },
      { key: "employerName", label: "Employer name", wide: true, autocomplete: "organization" },
      { key: "employerPhone", label: "Employer phone", type: "tel", wide: true },
      { key: "student", label: "Student?", options: MAYBE_YES_NO },
      { key: "creditRepair", label: "Used credit repair?", options: MAYBE_YES_NO },
      { key: "politicallyExposed", label: "Senior foreign political official, or related to one?", wide: true, options: MAYBE_YES_NO },
      {
        key: "cardPreference",
        label: "Kind of card wanted",
        wide: true,
        options: [
          ["", "Not set"], ["cash-back", "Cash back"], ["travel", "Travel"], ["airline", "Airline"], ["cruise", "Cruise"],
          ["low-interest", "Low interest rate"], ["student", "Student"], ["building-credit", "Building credit"], ["no-preference", "No preference"],
        ],
      },
      { key: "balanceTransfer", label: "Want a balance transfer?", wide: true, options: MAYBE_YES_NO },
      { key: "loanAmount", label: "Loan amount ($)", type: "number" },
      {
        key: "loanPurpose",
        label: "Loan purpose",
        options: [
          ["", "Not set"], ["debt-consolidation", "Debt consolidation"], ["credit-card-refinancing", "Credit card refinancing"],
          ["home-improvement", "Home improvement"], ["major-purchase", "Major purchase"], ["car", "Car"], ["medical", "Medical"],
          ["business", "Business"], ["moving", "Moving"], ["vacation", "Vacation"], ["wedding", "Wedding"], ["other", "Other"],
        ],
      },
      {
        key: "vehicle",
        label: "Vehicle",
        wide: true,
        options: [["", "Not set"], ["paid-off", "Own it, paid off"], ["loan", "Have an auto loan"], ["leasing", "Leasing"], ["none", "No vehicle"]],
      },
      { key: "securityQuestion", label: "Account security question to pick", placeholder: "A few words, e.g. first pet", wide: true },
      { key: "securityAnswer", label: "Its answer", type: "password", wide: true, autocomplete: "off" },
    ],
  },
  {
    title: "Permissions",
    fields: [
      { key: "agreeToTerms", label: "Tick required terms and soft-pull credit check authorizations for me", wide: true, options: MAYBE_YES_NO },
      { key: "contactConsent", label: "Agree to calls and texts where a form asks", wide: true, options: MAYBE_YES_NO },
    ],
  },
];

const SECRET_KEYS = ["ssn", "accountPassword", "securityAnswer"] as const;

function renderControl(spec: FieldSpec, current: string): HTMLElement {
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
          spec.key === "ssn" && profile?.ssnLast4 ? `Saved, ending ${profile.ssnLast4}`
          : spec.key === "accountPassword" && profile?.hasAccountPassword ? "Saved"
          : spec.key === "securityAnswer" && profile?.hasSecurityAnswer ? "Saved"
          : spec.placeholder ?? "",
        autocomplete: spec.autocomplete ?? "off",
      });
  const hint = spec.hint ? [h("small", { className: "field-hint", textContent: spec.hint })] : [];
  return h("label", { className: spec.wide ? "field wide" : "field" }, h("span", { textContent: spec.label }), control, ...hint);
}

let profile: ProfileView | null = null;

function renderSummary(): void {
  const summary = $("profile-summary");
  if (!profile) {
    summary.replaceChildren(h("p", { className: "empty-profile", textContent: "No profile yet. Add yours to start." }));
    $("profile-edit").textContent = "Add";
    return;
  }
  summary.replaceChildren(
    h("p", { className: "name", textContent: `${profile.firstName} ${profile.lastName}` }),
    h("p", { className: "meta", textContent: `${profile.city}, ${profile.state} · SSN ending ${profile.ssnLast4 ?? "----"}` }),
  );
  $("profile-edit").textContent = "Edit";
}

function openForm(): void {
  const form = $("profile-form") as HTMLFormElement;
  const controls = SECTIONS.flatMap(({ title, fields }) => [
    h("h3", { className: "form-section", textContent: title }),
    ...fields.map((spec) => renderControl(spec, (SECRET_KEYS as readonly string[]).includes(spec.key) || !profile ? "" : String(profile[spec.key as keyof ProfileView] ?? ""))),
  ]);
  const saved = renderSavedAnswers(profile?.savedAnswers ?? []);
  const error = h("div", { className: "form-error", hidden: true });
  const cancel = h("button", { className: "secondary", type: "button", textContent: "Cancel" });
  const save = h("button", { className: "primary", type: "submit", textContent: "Save" });
  cancel.addEventListener("click", closeForm);
  form.replaceChildren(...controls, ...saved.nodes, error, h("div", { className: "form-actions" }, cancel, save));
  form.onsubmit = async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const input = {
      ...data,
      annualIncome: Number(data.annualIncome),
      netAnnualIncome: data.netAnnualIncome ? Number(data.netAnnualIncome) : null,
      monthlyHousingPayment: Number(data.monthlyHousingPayment),
      loanAmount: data.loanAmount ? Number(data.loanAmount) : null,
      monthlyExpenses: data.monthlyExpenses ? Number(data.monthlyExpenses) : null,
      savedAnswers: saved.current(),
    } as unknown as ProfileInput;
    save.disabled = true;
    try {
      profile = await api.saveProfile(input);
      closeForm();
      // A changed email has its own ledger.
      void loadLedger();
    } catch (err) {
      showFormError(error, cleanIpcError(err));
    } finally {
      save.disabled = false;
    }
  };
  form.hidden = false;
  $("profile-summary").hidden = true;
  $("profile-edit").hidden = true;
}

/** The answers saved from sites, each removable (the site then asks again). */
function renderSavedAnswers(answers: SavedAnswer[]): { nodes: HTMLElement[]; current: () => SavedAnswer[] } {
  let kept = [...answers];
  const list = h("ul", { className: "saved-answers" });
  const render = () => {
    list.replaceChildren(
      ...(kept.length
        ? kept.map((answer) => {
            const remove = h("button", { className: "link danger", type: "button", textContent: "Remove" });
            remove.addEventListener("click", () => {
              kept = kept.filter((a) => a !== answer);
              render();
            });
            const question = answer.question.charAt(0).toUpperCase() + answer.question.slice(1);
            return h("li", {}, h("span", { className: "saved-question", textContent: question }), h("span", { className: "saved-answer", textContent: answer.answer }), remove);
          })
        : [h("li", { className: "saved-empty", textContent: "None yet. When you answer a site's question that your profile has no field for, your choice is saved here and used next time." })]),
    );
  };
  render();
  return { nodes: [h("h3", { className: "form-section", textContent: "Answers saved from sites" }), list], current: () => kept };
}

function closeForm(): void {
  ($("profile-form") as HTMLFormElement).hidden = true;
  $("profile-summary").hidden = false;
  $("profile-edit").hidden = false;
  renderSummary();
  renderSites();
}

function showFormError(container: HTMLElement, message: string): void {
  const prefix = "Profile not saved: ";
  if (message.startsWith(prefix)) {
    const problems = message.slice(prefix.length).split("; ").map((p) => p.charAt(0).toUpperCase() + p.slice(1));
    container.replaceChildren(h("strong", { textContent: "Fix these to save:" }), h("ul", {}, ...problems.map((p) => h("li", { textContent: p }))));
  } else {
    container.replaceChildren(message);
  }
  container.hidden = false;
}

/** Strips Electron's "Error invoking remote method 'x': Error: " prefix. */
function cleanIpcError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

// Sites and runs

let sites: SiteInfo[] = [];
/** Each site's live run state, as main last sent it. */
const states = new Map<string, RunState>();
/** Each site's last outcome for the profile's email, from main's ledger. */
let records = new Map<string, SiteRecord>();
let kind: SiteInfo["kind"] = "prequal";

async function loadLedger(): Promise<void> {
  records = new Map(Object.entries(await api.siteLedger()));
  renderSites();
}

/** A site's pill: its run going on, or else its last outcome, which survives a restart. */
function siteState(id: string): { state: RunState; className: string; label: string; title: string } {
  const live = states.get(id);
  const record = live === "running" || live === "needs-user" ? undefined : records.get(id);
  if (!record) {
    const state = live ?? "idle";
    return { state, className: state, label: STATE_LABELS[state], title: "" };
  }
  const hasAccount = record.account === "existing" && record.state === "stopped";
  // A form filled this session may still be in the panel; one from before is just done.
  const filled = record.state === "ready-to-submit" && record.done && live !== "ready-to-submit";
  // As Needs you lists it, however the run ended.
  const needed = !!needsYou(record);
  return {
    state: record.state,
    className: hasAccount || filled ? "submitted" : needed ? "parked" : record.state,
    label: hasAccount ? "Has account" : filled ? "Done" : needed ? STATE_LABELS.parked : STATE_LABELS[record.state],
    title: `Last run ${timeOf(record.at)}: ${record.reason}`,
  };
}

function isBusy(): boolean {
  return [...states.values()].some((s) => s === "running" || s === "needs-user") || !!goingYolo();
}

/** Why the Run and YOLO buttons are greyed out, or "" while they aren't. */
function whyNotRun(busy: boolean): string {
  if (!profile) return "Add your profile to run sites.";
  return busy ? "A site is running. Wait for it to end, or stop it." : "";
}

function renderSites(): void {
  const busy = isBusy();
  const why = whyNotRun(busy);
  for (const tab of ["prequal", "signup"] as const) {
    const count = sites.filter((s) => s.kind === tab).length;
    const button = $(`tab-${tab}`);
    button.setAttribute("aria-selected", String(tab === kind));
    button.replaceChildren(tab === "prequal" ? "Prequalification" : "Sign-ups", h("span", { className: "tab-count", textContent: String(count) }));
  }
  const yolo = $("yolo") as HTMLButtonElement;
  const count = sites.filter((s) => s.kind === kind).length;
  yolo.disabled = !!why || !count;
  yolo.title = why || `Run all ${count} ${KIND_NAMES[kind]} one after another`;
  // Without a profile, the list says why every button is greyed out.
  $("sites-note").hidden = !!profile;
  const filter = ($("site-filter") as HTMLInputElement).value.trim().toLowerCase();
  const shown = sites.filter((s) => s.kind === kind && s.name.toLowerCase().includes(filter));
  const empty = h("li", { className: "sites-empty", textContent: filter ? "No sites match." : "No sites yet." });
  $("sites").replaceChildren(
    ...(shown.length ? [] : [empty]),
    ...shown.map((site) => {
      const { state, className, label: pill, title } = siteState(site.id);
      const name = h("span", { className: "site-name", textContent: site.name, title: site.name });
      // The run waits on the user: its row carries the banner's controls.
      if (state === "needs-user") return h("li", { className: "site waiting", id: `site-${site.id}` }, name, h("span", { className: `pill ${className}`, textContent: pill, title }), handOffControls());
      const label = state === "running" ? "Running" : state === "idle" ? "Run" : "Run again";
      const run = h("button", { className: "secondary", type: "button", textContent: label, disabled: !!why, title: state === "running" ? "This site is running" : why });
      run.addEventListener("click", () => void runOne(site.id));
      return h("li", { className: "site" }, name, h("span", { className: `pill ${className}`, textContent: pill, title }), run);
    }),
  );
  const stop = $("stop");
  stop.hidden = !busy;
  stop.title = goingYolo() ? "Stops this site at once, and ends the YOLO run" : "Stops this site at once";
  renderNeeds();
  renderYolo();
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
  return goingYolo()?.attended ? "Sets this site aside under Needs you again, and goes on to the next" : "Ends this run, and sets the site aside under Needs you";
}

/** Reload, Skip and Continue, for a site row whose run waits on the user (the banner has its own). */
function handOffControls(): HTMLElement {
  const reload = h("button", { className: "secondary", type: "button", textContent: "Reload", title: "Loads the site's page in the panel again, for a check or page that got stuck" });
  const skip = h("button", { className: "secondary", type: "button", textContent: "Skip", title: skipTitle() });
  const go = h("button", { className: "primary", type: "button", textContent: "Continue", title: "Continues the run once you've done what it asks in the panel" });
  reload.addEventListener("click", () => api.reload());
  skip.addEventListener("click", () => api.skip());
  go.addEventListener("click", () => api.resume());
  return h("div", { className: "site-actions" }, reload, skip, go);
}

// Needs you: the sites whose last run needs the user, grouped by what for

const NEED_LABELS: Record<Need, string> = {
  "bot-check": "Bot checks",
  code: "Codes and emails",
  question: "Questions",
  review: "To review",
};

/** The current section's Needs you sites, by group, in list order: as a pass over them takes them. */
function needsGroups(): Array<[Need, SiteInfo[]]> {
  const ofKind = sites.filter((s) => s.kind === kind);
  return NEEDS.map((need): [Need, SiteInfo[]] => [need, ofKind.filter((s) => needsYou(records.get(s.id)) === need)]).filter(([, list]) => list.length);
}

/** What the pass confirmation shows, until it's started or cancelled: its plan, and its group or null for all. */
let passPlan: (YoloPlan & { need: Need | null }) | null = null;

function renderNeeds(): void {
  const groups = needsGroups();
  const total = groups.reduce((n, [, list]) => n + list.length, 0);
  const card = $("needs-card");
  card.hidden = !total && !passPlan;
  if (card.hidden) return;
  const why = whyNotRun(isBusy());
  $("needs-title").textContent = `Needs you · ${total}`;
  const all = $("needs-all") as HTMLButtonElement;
  all.disabled = !!why || !total;
  all.title = why || `Runs the ${total} again one at a time, each waiting for you where it needs you`;
  all.onclick = () => void confirmPass(null);
  $("needs-groups").replaceChildren(
    ...groups.flatMap(([need, list]) => {
      const head = h("h3", { className: "needs-group" }, h("span", { textContent: NEED_LABELS[need] }), h("span", { className: "tab-count", textContent: String(list.length) }));
      // With one group, Go through all does the same.
      if (groups.length > 1) {
        const go = h("button", { className: "link", type: "button", textContent: "Go through", disabled: !!why, title: why || `Runs these ${list.length} again one at a time, each waiting for you` });
        go.addEventListener("click", () => void confirmPass(need));
        head.append(go);
      }
      const rows = list.map((site) => {
        const reason = records.get(site.id)?.reason ?? "";
        const run = h("button", { className: "secondary", type: "button", textContent: "Run", disabled: !!why, title: why || "Runs it again, waiting for you where it needs you" });
        run.addEventListener("click", () => void runOne(site.id));
        return h(
          "li",
          { className: "needs-site" },
          h("span", { className: "site-name", textContent: site.name, title: site.name }),
          run,
          h("p", { className: "needs-reason", textContent: reason, title: reason }),
        );
      });
      return [head, h("ol", { className: "needs-list" }, ...rows)];
    }),
  );
}

async function confirmPass(need: Need | null): Promise<void> {
  closeConfirm();
  try {
    passPlan = { ...(await api.planPass(kind, need)), need };
  } catch (err) {
    addLog(cleanIpcError(err), true);
    return;
  }
  const { count, test } = passPlan;
  const what = `${count} ${count === 1 ? KIND_NAMES[kind].slice(0, -1) : KIND_NAMES[kind]}`;
  const parts = [
    need ? `Go through the ${what} under ${NEED_LABELS[need]}, one at a time?` : `Go through the ${what} that need you, one at a time?`,
    "Each runs again and waits for you where it needs you: do what it asks in the panel and click Continue, or Skip to set it aside again.",
    kind === "signup"
      ? "Each creates a real account once it is past that."
      : "Each waits on its final step for you to review and submit it, then the next one starts.",
  ];
  const message = $("pass-confirm-message");
  message.replaceChildren(parts.join(" "));
  if (test) message.append(h("strong", { className: "test-note", textContent: "Test mode: every run stops before its final button, so nothing is created." }));
  ($("pass-go") as HTMLButtonElement).textContent = `Go through ${count}`;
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
  const { kind: planned, need, count } = passPlan;
  closePass();
  try {
    await api.startPass(planned, need, count);
  } catch (err) {
    addLog(cleanIpcError(err), true);
  }
}

// YOLO runs: every site in a section, one after another

const KIND_NAMES: Record<SiteInfo["kind"], string> = { prequal: "prequalifications", signup: "sign-ups" };

const YOLO_LABELS: Record<YoloState, string> = {
  queued: "Queued",
  running: "Running",
  done: "Done",
  "needs-user": "Needs you",
  failed: "Failed",
  stopped: "Stopped",
};

/** The latest YOLO run of each section, as main last sent it. */
const yoloRuns: Partial<Record<SiteInfo["kind"], YoloRun>> = {};
/** The latest pass over Needs you, going on or ended this session. */
let pass: YoloRun | null = null;
/**
 * What the confirmation shows, until it's started or cancelled: a new YOLO run's plan, or with
 * `resume` the sites a section's last run didn't get to.
 */
let plan: (YoloPlan & { resume: boolean }) | null = null;

function goingYolo(): YoloRun | undefined {
  return [...Object.values(yoloRuns), ...(pass ? [pass] : [])].find((run) => !run.endedAt && !run.interrupted);
}

async function confirmYolo(): Promise<void> {
  try {
    plan = { ...(await api.planYolo(kind)), resume: false };
  } catch (err) {
    addLog(cleanIpcError(err), true);
    return;
  }
  ($("yolo-include-done") as HTMLInputElement).checked = false;
  closePass();
  renderConfirm();
}

function confirmResume(run: YoloRun): void {
  closePass();
  plan = { kind: run.kind, count: yoloLeft(run).length, done: 0, test: run.test, resume: true };
  renderConfirm();
}

/** The sites the confirmed run would take: the plan's, and its done ones if they're included. */
function plannedCount(): number {
  if (!plan) return 0;
  return plan.count + (($("yolo-include-done") as HTMLInputElement).checked ? plan.done : 0);
}

function renderConfirm(): void {
  if (!plan) return;
  const { kind: planned, done, test, resume } = plan;
  const count = plannedCount();
  const total = plan.count + done;
  const sites = (n: number) => `${n} ${n === 1 ? KIND_NAMES[planned].slice(0, -1) : KIND_NAMES[planned]}`;
  const doneWhat = planned === "signup" ? "done or already have an account" : "already done";
  const parts = [
    resume ? `Continue this YOLO run with the ${sites(count)} it didn't get to?`
    : !count ? `All ${sites(total)} are ${doneWhat}. Include them to run them again.`
    : count < total ? `Run ${count} of the ${sites(total)} one after another? ${done === 1 ? `1 that is ${doneWhat.replace("have", "has")} is` : `${done} that are ${doneWhat} are`} left out.`
    : `Run all ${sites(count)} one after another?`,
  ];
  if (count) {
    if (planned === "signup") {
      parts.push("Each creates a real account with your saved profile and account password.");
      if (!profile?.hasAccountPassword) parts.push("You have no account password saved, so most will need you.");
    } else {
      parts.push("Each is filled up to its final step and never submitted.");
    }
    parts.push("A site that needs you is set aside under Needs you, with why, and the next one starts.");
  }
  const message = $("yolo-confirm-message");
  message.replaceChildren(parts.join(" "));
  if (test) message.append(h("strong", { className: "test-note", textContent: "Test mode: every run stops before its final button, so nothing is created." }));
  $("yolo-include").hidden = resume || !done;
  $("yolo-include-label").textContent = `Include the ${done} ${planned === "signup" ? "done or with an account" : "already done"}`;
  const go = $("yolo-go") as HTMLButtonElement;
  go.textContent = resume ? `Continue ${count}` : count === total ? `Run all ${count}` : `Run ${count}`;
  go.disabled = !count;
  const confirm = $("yolo-confirm");
  confirm.hidden = false;
  confirm.scrollIntoView({ block: "nearest" });
}

function closeConfirm(): void {
  plan = null;
  $("yolo-confirm").hidden = true;
}

async function startYolo(): Promise<void> {
  if (!plan) return;
  const { kind: planned, resume } = plan;
  const count = plannedCount();
  const includeDone = count > plan.count;
  closeConfirm();
  try {
    if (resume) await api.resumeYolo(planned, count);
    else await api.startYolo(planned, count, includeDone);
  } catch (err) {
    addLog(cleanIpcError(err), true);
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
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return date.toDateString() === new Date().toDateString() ? time : `${date.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

function durationOf(entry: YoloSite): string {
  if (!entry.startedAt || !entry.endedAt) return "";
  const seconds = Math.round((Date.parse(entry.endedAt) - Date.parse(entry.startedAt)) / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** "4:05": a wait's time left. */
function clockOf(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The wait before a YOLO run's next site, counting down. */
function renderWait(): void {
  const waiting = goingYolo()?.waiting;
  $("yolo-wait").hidden = !waiting;
  if (!waiting) return;
  const left = Date.parse(waiting.until) - Date.now();
  $("yolo-wait-time").textContent = left > 0 ? `Next site in ${clockOf(left)}.` : "Next site starting.";
  $("yolo-wait-reason").textContent = waiting.reason;
}

/** The YOLO run going on, or else the current section's last one, or else its pass over Needs you. */
function renderYolo(): void {
  const run = goingYolo() ?? yoloRuns[kind] ?? (pass?.kind === kind ? pass : undefined);
  $("yolo-card").hidden = !run;
  if (!run) return;
  const going = !run.endedAt && !run.interrupted;
  const count = (state: YoloState) => run.sites.filter((s) => s.state === state).length;
  $("yolo-title").textContent = `${run.attended ? "Needs you pass" : "YOLO"} · ${run.kind === "prequal" ? "Prequalification" : "Sign-ups"}${run.test ? " · test" : ""}`;
  renderWait();
  const stop = $("yolo-stop") as HTMLButtonElement;
  stop.hidden = !going;
  stop.disabled = run.stopping;
  stop.textContent = run.stopping ? "Stopping after this site" : "Stop after this site";
  stop.title = run.stopping ? "The YOLO run ends once this site's run does" : "Lets this site's run finish, then ends the YOLO run";
  const why = whyNotRun(isBusy());
  const left = yoloLeft(run).length;
  const resume = $("yolo-resume") as HTMLButtonElement;
  // A pass's sites are still under Needs you, to go through again.
  resume.hidden = going || !left || !!run.attended;
  resume.disabled = !!why;
  resume.title = why || `Runs the ${left} sites this YOLO run didn't get to`;
  resume.textContent = `Continue the ${left} left`;
  const began = run.resumedAt ? `Continued ${timeOf(run.resumedAt)}` : `Started ${timeOf(run.startedAt)}`;
  const ended = going ? began
    : run.interrupted ? `${began}; the app closed before it ended`
    : `${count("queued") ? "Stopped" : "Finished"} ${timeOf(run.endedAt!)}`;
  const tally = (["running", "done", "needs-user", "failed", "stopped", "queued"] as const)
    .filter((state) => count(state))
    .map((state) => `${count(state)} ${state === "needs-user" && count(state) > 1 ? "need you" : YOLO_LABELS[state].toLowerCase()}`);
  if (run.skipped) tally.push(`${run.skipped} skipped as done`);
  $("yolo-summary").textContent = [`${ended}`, ...tally].join(" · ");

  const row = (entry: YoloSite) => {
    const time = [entry.startedAt && timeOf(entry.startedAt), durationOf(entry)].filter(Boolean).join(" · ");
    // A pass's site waiting on the user right now.
    const waiting = entry.state === "running" && states.get(entry.id) === "needs-user";
    const label = waiting ? "Needs you" : entry.state === "needs-user" ? NEED_LABELS[entry.need ?? needOf(entry.reason)] : YOLO_LABELS[entry.state];
    const children: Array<Node | string> = [
      h("span", { className: "site-name", textContent: entry.name, title: entry.name }),
      h("span", { className: `pill yolo-${waiting ? "needs-user" : entry.state}`, textContent: label }),
    ];
    if (entry.reason || time) children.push(h("p", { className: "yolo-reason" }, ...(time ? [h("time", { textContent: time })] : []), entry.reason));
    return h("li", { className: "yolo-site" }, ...children);
  };
  // In queue order: the sites that need you are listed by what for under Needs you.
  $("yolo-sites").replaceChildren(h("ol", { className: "yolo-list" }, ...run.sites.map(row)));
}

/** The Activity lines shown until "Show all" is clicked (styles.css's .log:not(.all)), and kept at most. */
const LOG_SHOWN = 8;
const LOG_KEPT = 500;

/** Newest first, the last few shown whole: no inner scroller cuts a line in half. */
function addLog(message: string, failed = false): void {
  const log = $("log");
  log.querySelector(".log-empty")?.remove();
  const time = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  log.prepend(h("li", { className: failed ? "failed" : "" }, h("time", { textContent: time }), h("span", { textContent: message })));
  while (log.childElementCount > LOG_KEPT) log.lastElementChild!.remove();
  renderLogMore();
}

function renderLogMore(): void {
  const log = $("log");
  const more = $("log-more");
  more.hidden = log.childElementCount <= LOG_SHOWN;
  more.textContent = log.classList.contains("all") ? "Show fewer" : `Show all ${log.childElementCount}`;
}

function onStatus(status: RunStatus): void {
  states.set(status.siteId, status.state);
  // A run can save answers to the profile; show them once it's done.
  if (status.state !== "running" && status.state !== "needs-user" && ($("profile-form") as HTMLFormElement).hidden) {
    void api.getProfile().then((p) => {
      profile = p;
      renderSummary();
    });
  }
  const site = sites.find((s) => s.id === status.siteId);
  addLog(`${site?.name ?? status.siteId}: ${status.message}`, status.state === "failed");
  const waiting = status.state === "needs-user";
  $("handoff").hidden = !waiting;
  if (waiting) {
    $("handoff-site").textContent = `${site?.name ?? status.siteId} needs you`;
    $("handoff-message").textContent = status.message;
    $("handoff-skip").title = skipTitle();
  }
  // The site's tab shows its row, waiting there with the same controls.
  if (waiting && site && site.kind !== kind) {
    kind = site.kind;
    closeConfirm();
    closePass();
  }
  renderSites();
  if (waiting) document.getElementById(`site-${status.siteId}`)?.scrollIntoView({ block: "nearest" });
}

async function init(): Promise<void> {
  $("profile-edit").addEventListener("click", openForm);
  $("handoff-continue").addEventListener("click", () => api.resume());
  $("handoff-skip").addEventListener("click", () => api.skip());
  $("handoff-reload").addEventListener("click", () => api.reload());
  $("pass-cancel").addEventListener("click", closePass);
  $("pass-go").addEventListener("click", () => void startPass());
  $("yolo-wait-end").addEventListener("click", () => api.endYoloWait());
  setInterval(renderWait, 1000);
  $("stop").addEventListener("click", () => api.cancel());
  $("yolo").addEventListener("click", () => void confirmYolo());
  $("yolo-cancel").addEventListener("click", closeConfirm);
  $("yolo-go").addEventListener("click", () => void startYolo());
  $("yolo-stop").addEventListener("click", () => api.stopYolo());
  $("yolo-resume").addEventListener("click", () => {
    const run = yoloRuns[kind];
    if (run) confirmResume(run);
  });
  $("yolo-include-done").addEventListener("change", renderConfirm);
  for (const tab of ["prequal", "signup"] as const) {
    $(`tab-${tab}`).addEventListener("click", () => {
      if (tab !== kind) {
        closeConfirm();
        closePass();
      }
      kind = tab;
      renderSites();
    });
  }
  $("site-filter").addEventListener("input", renderSites);
  const theme = $("theme") as HTMLSelectElement;
  theme.addEventListener("change", () => void api.setTheme(theme.value as Theme));
  $("log").append(h("li", { className: "log-empty", textContent: "Nothing yet." }));
  $("log-more").addEventListener("click", () => {
    $("log").classList.toggle("all");
    renderLogMore();
  });
  api.onStatus(onStatus);
  api.onYolo(onYolo);
  api.onLedger((siteId, record) => {
    records.set(siteId, record);
    renderSites();
  });
  initGmail(api, h, $("gmail-card"), cleanIpcError);
  let current: RunStatus | null;
  let ledger: Record<string, SiteRecord>;
  let runs: YoloRun[];
  [profile, sites, runs, ledger, theme.value, current] = await Promise.all([api.getProfile(), api.listSites(), api.lastYoloRuns(), api.siteLedger(), api.getTheme(), api.currentRun()]);
  records = new Map(Object.entries(ledger));
  for (const run of runs) {
    if (run.attended) pass = run;
    else yoloRuns[run.kind] = run;
  }
  renderSummary();
  // A run going on as the sidebar loads (it was reloaded): its banner and Stop show again.
  if (current) onStatus(current);
  else renderSites();
}

void init();
