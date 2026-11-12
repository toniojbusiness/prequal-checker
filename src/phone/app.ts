import { t, addCatalog, tfn, formatDate, formatDateTime, formatList, formatNumber, formatTime, isLanguage, language, languageFor, LANGUAGES, locale, localize, tn, setLanguage } from "../shared/i18n";
import { MESSAGES } from "../shared/locales/messages";
import { PHONE } from "../shared/locales/phone";
import { readPairingCode, shownCode } from "../shared/phoneCrypto";
import type { LastRunView, PromptView, QuestionView, ResultView, RunningView, StateMessage, YoloPlanView } from "../shared/phoneProtocol";
import type { YoloScope } from "../shared/types";
import { fromBase64Url } from "../shared/bytes";
import { splitShares } from "../shared/shares";
import { PhoneAuth, SignInProblem } from "./auth";
import { CONFIG } from "./config";
import { Link } from "./link";
import { Kept } from "./storage";

/**
 * The phone app (docs/aws-architecture.md, "The phone companion, as built"): an installable web app,
 * signed in with the OneProfile account and paired with one of its computers, from which the user
 * sees what the computer runs, starts a YOLO run (a section, or Everything) or the scheduled run
 * now, stops it, types a code a run waits on, answers a site's questions, sees the profile's
 * results, and asks to be told when a YOLO run finishes. It never has a profile's values: the
 * computer tells it only names, outcomes and what runs wait on, and does every run itself.
 */

type Props<K extends keyof HTMLElementTagNameMap> = Partial<Omit<HTMLElementTagNameMap[K], "style">> & { className?: string };

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<K> = {}, ...children: Array<Node | string | null>): HTMLElementTagNameMap[K] {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.filter((c): c is Node | string => c !== null));
  return el;
}

// The app's language: the one chosen on this phone, else the phone's own where the app has it, else English.
const LANGUAGE_KEY = "language";
addCatalog(MESSAGES);
addCatalog(PHONE);
const chosenLanguage = localStorage.getItem(LANGUAGE_KEY);
setLanguage(isLanguage(chosenLanguage) ? chosenLanguage : languageFor(navigator.languages ?? [navigator.language]));
document.documentElement.lang = locale();
// The service worker says its notification in it too (sw.ts): it reads it from here.
void caches?.open("oneprofile-settings").then((cache) => cache.put("language", new Response(language()))).catch(() => undefined);

const app = document.getElementById("app")!;
const kept = new Kept();
const auth = new PhoneAuth(kept);

/** What the app shows. */
type Screen = "loading" | "signin" | "code" | "pair" | "home";
let screen: Screen = "loading";
/** A line over the screen: what just happened, or went wrong. */
let notice: { text: string; bad: boolean } | null = null;
let state: StateMessage | null = null;
let relayOnline = false;
let computerOnline = false;

/** The pairing code from the QR code's address (#pair=...), kept for after the sign-in. */
let fromAddress = (() => {
  const match = /[#&]pair=([0-9A-Za-z-]{8,9})/.exec(location.hash);
  const code = match ? readPairingCode(match[1]!) : null;
  if (code) {
    sessionStorage.setItem("pairCode", code);
    history.replaceState(null, "", location.pathname);
  }
  return sessionStorage.getItem("pairCode");
})();

const link = new Link(auth, kept, {
  state: (next) => {
    state = next;
    renderHome();
  },
  online: (relay, computer) => {
    relayOnline = relay;
    computerOnline = computer;
    renderHome();
  },
  unpaired: () => {
    state = null;
    say(t("This phone was unpaired from your computer. Pair it again to use it."), true);
    go("pair");
  },
  signedOut: (message) => {
    state = null;
    say(localize(message), true);
    go("signin");
  },
});

function say(text: string, bad = false): void {
  notice = { text, bad };
  renderNotice();
}

function go(next: Screen): void {
  screen = next;
  render();
}

/** Whether the app is open from the Home Screen, as an installed app. */
function standalone(): boolean {
  return matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

// The page's frame: the header, the notice line, and the screen under them.
const header = h("header", { className: "top" });
const noticeLine = h("p", { className: "notice", role: "status", hidden: true });
const main = h("main", { className: "screen" });
app.replaceChildren(header, noticeLine, main);

function renderNotice(): void {
  noticeLine.hidden = !notice;
  noticeLine.className = `notice${notice?.bad ? " bad" : ""}`;
  noticeLine.textContent = notice?.text ?? "";
}

function renderHeader(): void {
  const computer = state?.computer.label ?? link.current()?.computer.label;
  const good = screen === "home" && relayOnline && computerOnline && !(state && !state.remote);
  const status = screen !== "home" ? null : !relayOnline ? t("Connecting…") : !computerOnline ? t("Computer not connected") : state && !state.remote ? t("Remote control off") : t("Connected");
  header.replaceChildren(
    h("div", { className: "brand" }, logo(), h("div", {}, h("h1", { textContent: "OneProfile" }), ...(computer && screen === "home" ? [h("p", { className: "computer", textContent: computer })] : []))),
    ...(status ? [h("span", { className: `status${good ? " good" : ""}`, textContent: status })] : []),
  );
}

/** OneProfile's mark, as the desktop app's (src/renderer/logo.ts). */
function logo(): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 48 48");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("logo");
  for (const [tag, attributes] of [
    ["rect", { x: "0", y: "0", width: "48", height: "48", rx: "12", class: "logo-tile" }],
    ["circle", { cx: "18", cy: "20", r: "5", class: "logo-mark" }],
    ["path", { d: "M10 34c1.2-5 4.4-7.5 8-7.5s6.8 2.5 8 7.5", class: "logo-line" }],
    ["path", { d: "M29 18h10M29 24h10M29 30h6", class: "logo-line" }],
  ] as const) {
    const el = document.createElementNS(NS, tag);
    for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
    svg.append(el);
  }
  return svg;
}

/** The hint to add the app to the Home Screen, on an iPhone's Safari: notifications need it. */
function installHint(): HTMLElement | null {
  if (standalone() || !isIos) return null;
  return h("div", { className: "card hint" }, h("p", {}, h("strong", { textContent: t("Add OneProfile to your Home Screen") })), h("p", { textContent: t("Tap the Share button, then Add to Home Screen, and open OneProfile from there. It then works like an app, and can tell you when a YOLO run finishes.") }));
}

/** A button that does `work` once at a time, saying what went wrong. */
function button(label: string, className: string, work: () => Promise<unknown>, props: Props<"button"> = {}): HTMLButtonElement {
  const el = h("button", { type: "button", className, textContent: label, ...props });
  el.addEventListener("click", () => {
    if (el.disabled) return;
    el.disabled = true;
    notice = null;
    renderNotice();
    void work().then(
      () => (el.disabled = false),
      (err: unknown) => {
        el.disabled = false;
        say(localize(err instanceof Error ? err.message : String(err)), true);
      },
    );
  });
  return el;
}

function renderSignIn(): void {
  const email = h("input", { type: "email", name: "email", autocomplete: "username", inputMode: "email", required: true, value: auth.email() ?? "" });
  const password = h("input", { type: "password", name: "password", autocomplete: "current-password", required: true });
  const form = h(
    "form",
    { className: "card form" },
    h("h2", { textContent: t("Sign in") }),
    h("p", { className: "muted", textContent: t("With your OneProfile account, the one you use on your computer.") }),
    h("label", { className: "field" }, h("span", { textContent: t("Email") }), email),
    h("label", { className: "field" }, h("span", { textContent: t("Password") }), password),
    h("button", { type: "submit", className: "primary wide", textContent: t("Sign in") }),
    h("p", { className: "muted small", textContent: t("Forgot your password, or don't have an account yet? Use OneProfile on your computer, then sign in here.") }),
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const submit = form.querySelector("button[type=submit]") as HTMLButtonElement;
    submit.disabled = true;
    notice = null;
    renderNotice();
    void auth.signIn(email.value, password.value).then(
      (outcome) => (outcome === "code" ? go("code") : signedIn()),
      (err: unknown) => {
        submit.disabled = false;
        say(err instanceof SignInProblem ? localize(err.message) : t("Signing in didn't work: {problem}", { problem: String(err) }), true);
      },
    );
  });
  main.replaceChildren(...[installHint(), form].filter((n): n is HTMLElement => !!n));
  if (!email.value) email.focus();
}

function renderCode(): void {
  const code = h("input", { type: "text", name: "code", autocomplete: "one-time-code", inputMode: "numeric", maxLength: 6, required: true });
  const form = h(
    "form",
    { className: "card form" },
    h("h2", { textContent: t("Authenticator code") }),
    h("p", { className: "muted", textContent: t("Enter the 6-digit code your authenticator app shows for OneProfile.") }),
    h("label", { className: "field" }, h("span", { textContent: t("Code") }), code),
    h("button", { type: "submit", className: "primary wide", textContent: t("Continue") }),
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void auth.submitCode(code.value).then(signedIn, (err: unknown) => say(localize(err instanceof Error ? err.message : String(err)), true));
  });
  main.replaceChildren(form);
  code.focus();
}

function renderPair(): void {
  const code = h("input", { type: "text", name: "pairingCode", autocomplete: "off", autocapitalize: "characters", spellcheck: false, maxLength: 9, required: true, value: fromAddress ? shownCode(fromAddress) : "", placeholder: "K7QM-3XRD", className: "code-input" });
  const form = h(
    "form",
    { className: "card form" },
    h("h2", { textContent: t("Pair with your computer") }),
    fromAddress
      ? h("p", { className: "muted", textContent: t("The code from your computer's QR code is filled in. Check it matches the one your computer shows, then pair.") })
      : h("ol", { className: "steps" }, h("li", { textContent: t("In OneProfile on your computer, find the Phone card and choose Pair a phone.") }), h("li", { textContent: t("Enter the code it shows.") })),
    h("label", { className: "field" }, h("span", { textContent: t("Pairing code") }), code),
    h("button", { type: "submit", className: "primary wide", textContent: t("Pair") }),
    h("p", { className: "muted small", textContent: t("Your profiles stay on your computer: this phone never gets them. What the two say to each other is encrypted end to end.") }),
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const submit = form.querySelector("button[type=submit]") as HTMLButtonElement;
    submit.disabled = true;
    submit.textContent = t("Pairing…");
    notice = null;
    renderNotice();
    void link.pairWith(code.value).then(
      () => {
        sessionStorage.removeItem("pairCode");
        fromAddress = null;
        say(t("Paired. Your computer's runs show here."));
        go("home");
      },
      (err: unknown) => {
        submit.disabled = false;
        submit.textContent = t("Pair");
        say(localize(err instanceof Error ? err.message : String(err)), true);
      },
    );
  });
  main.replaceChildren(...[installHint(), form, h("div", { className: "actions" }, button(t("Sign out"), "link", signOut))].filter((n): n is HTMLElement => !!n));
}

// The home screen: its parts made once, each updated as the computer's state comes.

const runningCard = h("section", { className: "card running", hidden: true });
const lastRunCard = h("section", { className: "card last-run", hidden: true });
const promptsPart = h("div", { className: "prompts" });
const startCard = h("section", { className: "card start", hidden: true });
const scheduleCard = h("section", { className: "card schedule", hidden: true });
const resultsCard = h("section", { className: "card results", hidden: true });
const questionsCard = h("section", { className: "card questions", hidden: true });
const settingsCard = h("section", { className: "card settings" });
const blockedLine = h("div", { className: "card blocked", hidden: true });
const waitingLine = h("p", { className: "muted waiting", textContent: t("Waiting for your computer…") });
/** Each part's last signature: a part whose state didn't change isn't made again, so what is typed in it stays. */
const drawn = new Map<string, string>();
const prompts = new Map<string, HTMLElement>();

function changed(part: string, value: unknown): boolean {
  const signature = JSON.stringify(value);
  if (drawn.get(part) === signature) return false;
  drawn.set(part, signature);
  return true;
}

function renderHome(): void {
  if (screen !== "home") return;
  renderHeader();
  if (!main.contains(settingsCard)) {
    drawn.clear();
    main.replaceChildren(...[installHint(), waitingLine, blockedLine, runningCard, promptsPart, lastRunCard, startCard, scheduleCard, questionsCard, resultsCard, settingsCard].filter((n): n is HTMLElement => !!n));
  }
  waitingLine.hidden = !!state && computerOnline;
  waitingLine.textContent = !relayOnline ? t("Connecting…") : t("Your computer isn't connected. Open OneProfile on it, signed in to this account.");
  blockedLine.hidden = !state?.blocked;
  if (state?.blocked && changed("blocked", state.blocked)) blockedLine.replaceChildren(h("p", { textContent: localize(state.blocked) }));
  drawRunning(state?.running ?? null);
  drawLastRun(state?.running?.kind === "yolo" ? null : (state?.lastRun ?? null));
  drawPrompts(state?.prompts ?? []);
  drawStart();
  drawSchedule();
  drawQuestions(state?.questions ?? []);
  drawResults(state?.results ?? []);
  drawSettings();
}

function drawRunning(running: RunningView | null): void {
  runningCard.hidden = !running;
  if (!running || !changed("running", { running, asked: state?.prompts.map((p) => p.site) })) return;
  const meter = h("div", { className: "meter", role: "progressbar", ariaValueMin: "0", ariaValueMax: String(running.total), ariaValueNow: String(running.ended) }, h("span", {}));
  // The page's CSP takes no inline style: set through the CSSOM, which it allows.
  (meter.firstChild as HTMLElement).style.width = `${running.total ? Math.round((running.ended / running.total) * 100) : 0}%`;
  // A site run alone is its name and its step: no counts.
  const alone = running.kind === "site";
  const counts = alone ? "" : [running.pace ? localize(running.pace) : "", tn(running.done, "{n} done", "{n} done"), ...(running.needs ? [tn(running.needs, "{n} needs you", "{n} need you")] : []), ...(running.failed ? [tn(running.failed, "{n} failed", "{n} failed")] : [])].filter(Boolean).join(" · ");
  const stop = running.stopping
    ? h("p", { className: "muted", textContent: t("Stopping after the sites running.") })
    : button(alone ? t("Stop") : t("Stop after the sites running"), "secondary wide danger", async () => {
        await link.ask({ t: "stop" });
        say(alone ? t("Stopped {site}.", { site: running.title }) : t("Stopping. The sites running finish first."));
      });
  runningCard.replaceChildren(
    h("div", { className: "card-head" }, h("h2", { textContent: localize(running.title) }), ...(running.scheduled ? [h("span", { className: "pill", textContent: localize(running.scheduled) })] : [])),
    ...(running.profile ? [h("p", { className: "muted", textContent: running.profile })] : []),
    ...(running.kind !== "site" ? [h("p", { className: "progress" }, ...tfn<Node>(running.total, "{ended} of {n} site", "{ended} of {n} sites", { ended: h("strong", { textContent: formatNumber(running.ended) }) }), ...(running.left ? [h("span", { className: "left", textContent: localize(running.left) })] : [])), meter] : []),
    ...(running.section ? [h("p", { className: "muted", textContent: t("Now: {section}", { section: localize(running.section) }) })] : []),
    ...(counts ? [h("p", { className: "muted", textContent: counts })] : []),
    ...(running.waiting ? [h("p", { className: "wait", textContent: t("Next site at {time}. {reason}", { time: formatTime(new Date(running.waiting.until)), reason: localize(running.waiting.reason) }) })] : []),
    // Its step, but not one a prompt below already says.
    ...(alone ? running.now.filter((n) => !(n.needsYou && state?.prompts.some((p) => p.site === n.site))).map((n) => h("p", { className: n.needsYou ? "wait" : "muted", textContent: localize(n.step) })) : []),
    ...(running.now.length && !alone ? [h("ul", { className: "now" }, ...running.now.map((n) => h("li", { className: n.needsYou ? "asks" : "" }, h("span", { className: "site", textContent: n.site }), h("span", { className: "step", textContent: localize(n.step) }))))] : []),
    ...(state?.remote ? [stop] : []),
  );
}

/** Time left on a code's wait: "0:38". */
function leftOf(until: string): string {
  const seconds = Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function drawPrompts(list: readonly PromptView[]): void {
  for (const [id, el] of prompts) {
    if (list.some((p) => p.id === id)) continue;
    el.remove();
    prompts.delete(id);
  }
  for (const prompt of list) {
    const shown = prompts.get(prompt.id);
    if (shown) {
      const clock = shown.querySelector(".clock");
      if (clock && prompt.until) clock.textContent = leftOf(prompt.until);
      continue;
    }
    const el = promptCard(prompt);
    prompts.set(prompt.id, el);
    promptsPart.append(el);
  }
}

function promptCard(prompt: PromptView): HTMLElement {
  // Skipping is the one thing a step's prompt can do here, so it is its button; beside a code or answers, a link.
  const skip = prompt.canSkip ? button(t("Skip this site"), prompt.kind === "step" ? "secondary wide" : "link", async () => {
        await link.ask({ t: "skip", prompt: prompt.id });
        say(t("Skipped {site}. It waits in Needs you on your computer.", { site: prompt.site }));
      }) : null;
  const head = h("div", { className: "card-head" }, h("h2", { textContent: prompt.site }), ...(prompt.until ? [h("span", { className: "pill warn clock", textContent: leftOf(prompt.until) })] : []));
  if (prompt.kind === "code") {
    const code = h("input", { type: "text", inputMode: "numeric", autocomplete: "one-time-code", maxLength: 12, placeholder: t("Code"), className: "code-input" });
    const send = button(t("Send code"), "primary", async () => {
      const value = code.value.trim();
      if (!/^[A-Za-z0-9-]{3,12}$/.test(value)) throw new Error(t("Enter the code the site emailed you."));
      await link.ask({ t: "answer", prompt: prompt.id, code: value });
      say(t("Sent {site} the code.", { site: prompt.site }));
    });
    return h("section", { className: "card prompt" }, head, h("p", { textContent: localize(prompt.reason) }), h("div", { className: "row" }, code, send), ...(skip ? [h("div", { className: "row end" }, skip)] : []));
  }
  if (prompt.kind === "question") {
    const fields = (prompt.questions ?? []).map((q) => questionField(q.question, q.control, q.options));
    const save = button(t("Answer"), "primary", async () => {
      const answers = fields.map((f) => ({ question: f.question, answer: f.value() }));
      if (answers.some((a) => !a.answer)) throw new Error(t("Answer each question."));
      await link.ask({ t: "answer", prompt: prompt.id, answers });
      say(t("Answered {site}'s questions. It's saved for next time too.", { site: prompt.site }));
    });
    return h("section", { className: "card prompt" }, head, h("p", { textContent: localize(prompt.reason) }), ...fields.map((f) => f.el), h("div", { className: "row end" }, skip, save));
  }
  return h("section", { className: "card prompt step" }, head, h("p", { textContent: localize(prompt.reason) }), skip);
}

/** A question's field: a choice's options, or a box to type in. */
function questionField(question: string, control: "text" | "choice", options: readonly string[]): { el: HTMLElement; question: string; value(): string } {
  if (control === "choice") {
    const select = h("select", {}, h("option", { value: "", textContent: t("Choose…") }), ...options.map((o) => h("option", { value: o, textContent: o })));
    return { el: h("label", { className: "field" }, h("span", { textContent: question }), select), question, value: () => select.value };
  }
  const input = h("input", { type: "text" });
  return { el: h("label", { className: "field" }, h("span", { textContent: question }), input), question, value: () => input.value.trim() };
}

// The start form: what to run, for which profiles, how many sites at once, and its plan before it starts.

/**
 * What the form has picked: the section or Everything, the profiles (one, or several at once where
 * the computer runs them so, StateMessage.together) and Sites at once, of them all.
 */
let choice: { scope: YoloScope | null; profileIds: string[]; parallel: number } = { scope: null, profileIds: [], parallel: 1 };
/** The plan of each profile picked, once the computer has answered. */
let plans = new Map<string, YoloPlanView>();
let planning = 0;

async function askPlan(): Promise<void> {
  if (!choice.scope || !choice.profileIds.length) return;
  const asked = ++planning;
  plans = new Map();
  drawn.delete("start");
  drawStart();
  try {
    for (const profileId of choice.profileIds) {
      const reply = await link.ask({ t: "plan", profileId, scope: choice.scope });
      if (asked !== planning || reply.t !== "plan") return;
      if (reply.plan) plans.set(profileId, reply.plan);
    }
  } catch (err) {
    if (asked === planning) say(localize(err instanceof Error ? err.message : String(err)), true);
  }
  drawn.delete("start");
  drawStart();
}

function planText(p: YoloPlanView): string {
  const total = p.count + p.done;
  if (!p.count) return tn(total, "The {n} site is done already.", "All {n} sites are done already.");
  return [
    ...(p.note ? [localize(p.note)] : []),
    tn(p.count, "Runs {n} site.", "Runs {n} sites."),
    ...(p.done ? [tn(p.done, "{n} already done is left out.", "{n} already done are left out.")] : []),
    ...(p.sections?.length ? [`${p.sections.filter((s) => s.count).map((s) => `${localize(s.title)} ${formatNumber(s.count)}`).join(", ")}.`] : []),
    ...(p.trialOnly ? [t("On the free trial, sign-ups only.")] : []),
    ...(p.waiting ?? []).map((w) => tn(w.count, "{n} {platform} site waits for codes.", "{n} {platform} sites wait for codes.", { platform: w.platform })),
    ...(p.test ? [t("Test mode: nothing is submitted.")] : []),
  ].join(" ");
}

function drawStart(): void {
  const can = !!state && state.remote && !state.running && !state.blocked && state.choices.length > 0 && computerOnline;
  startCard.hidden = !can;
  if (!can || !state) return;
  const ids = state.profiles.map((p) => p.id);
  choice.profileIds = choice.profileIds.filter((id) => ids.includes(id));
  if (!choice.profileIds.length && state.profile) choice.profileIds = [state.profile];
  // An older computer runs one profile at a time: the first picked.
  const together = !!state.together && state.profiles.length > 1;
  if (!together) choice.profileIds = choice.profileIds.slice(0, 1);
  if (!choice.scope || !state.choices.some((c) => c.scope === choice.scope)) choice.scope = state.choices[0]!.scope;
  choice.parallel = Math.max(Math.min(choice.parallel, state.maxParallel), Math.min(choice.profileIds.length, state.maxParallel));
  if (!changed("start", { choices: state.choices, profiles: state.profiles, maxParallel: state.maxParallel, together, choice, plans: [...plans] })) return;
  if (!plans.size && planning === 0) void askPlan();
  const scopes = h("div", { className: "choices" }, ...state.choices.map((c) => {
    const input = h("input", { type: "radio", name: "scope", value: c.scope, checked: c.scope === choice.scope });
    input.addEventListener("change", () => {
      choice.scope = c.scope;
      void askPlan();
    });
    return h("label", { className: "choice" }, input, h("span", { textContent: localize(c.title) }));
  }));
  const profile = h("select", { name: "profile" }, ...state.profiles.map((p) => h("option", { value: p.id, textContent: p.name, selected: p.id === choice.profileIds[0] })));
  profile.addEventListener("change", () => {
    choice.profileIds = [profile.value];
    void askPlan();
  });
  // Several at once: each a box, at least one ticked; the computer shares Sites at once between them.
  const picks = h("div", { className: "choices" }, ...state.profiles.map((p) => {
    const input = h("input", { type: "checkbox", name: "profiles", value: p.id, checked: choice.profileIds.includes(p.id), disabled: choice.profileIds.length === 1 && choice.profileIds[0] === p.id });
    input.addEventListener("change", () => {
      choice.profileIds = ids.filter((id) => (id === p.id ? input.checked : choice.profileIds.includes(id)));
      // A second profile: the computer's most to start with, shared between them.
      if (choice.profileIds.length > 1 && input.checked) choice.parallel = state!.maxParallel;
      void askPlan();
    });
    return h("label", { className: "choice" }, input, h("span", { textContent: p.name }));
  }));
  const least = Math.min(choice.profileIds.length, state.maxParallel);
  const parallel = h("select", { name: "parallel" }, ...Array.from({ length: state.maxParallel - least + 1 }, (_, i) => h("option", { value: String(i + least), textContent: String(i + least), selected: i + least === choice.parallel })));
  parallel.addEventListener("change", () => {
    choice.parallel = Number(parallel.value);
    drawn.delete("start");
    drawStart();
  });
  const several = choice.profileIds.length > 1;
  const shares = splitShares(choice.parallel, choice.profileIds.length);
  const picked = choice.profileIds.map((id, i) => ({ id, plan: plans.get(id), parallel: shares[i]! }));
  const ready = picked.every((p) => p.plan);
  const count = picked.reduce((n, p) => n + (p.plan?.count ?? 0), 0);
  const name = (id: string) => state!.profiles.find((p) => p.id === id)?.name ?? t("A profile");
  const go = button(ready ? (count ? tn(count, "Start {n} site", "Start {n} sites") : t("Nothing to run")) : t("Working out the sites…"), "primary wide", async () => {
    const running = picked.filter((p) => p.plan?.count);
    if (!ready || !running.length || !choice.scope) return;
    const [first] = running;
    await link.ask({
      t: "start", profileId: first!.id, scope: choice.scope, count: first!.plan!.count, parallel: several ? first!.parallel : choice.parallel,
      ...(running.length > 1 ? { profiles: running.map((p) => ({ profileId: p.id, count: p.plan!.count, parallel: Math.min(p.parallel, p.plan!.count) })) } : {}),
    });
    say(t("Started. It runs on your computer."));
    plans = new Map();
    planning = 0;
  }, { disabled: !ready || !count });
  const told = !ready ? t("Asking your computer which sites it would run…")
    : several ? picked.map((p) => t("{profile}: {plan}", { profile: name(p.id), plan: planText(p.plan!) })).join(" ")
    : planText(picked[0]!.plan!);
  startCard.replaceChildren(
    h("div", { className: "card-head" }, h("h2", { textContent: t("Start a YOLO run") })),
    h("fieldset", {}, h("legend", { textContent: t("What to run") }), scopes),
    ...(together ? [h("fieldset", {}, h("legend", { textContent: t("Profiles, at the same time") }), picks)]
      : state.profiles.length > 1 ? [h("label", { className: "field" }, h("span", { textContent: t("Profile") }), profile)] : []),
    h("label", { className: "field inline" }, h("span", { textContent: several ? t("Sites at once, {shares}", { shares: formatList(shares.map((n) => formatNumber(n))) }) : t("Sites at once") }), parallel),
    h("p", { className: "muted plan", textContent: told }),
    h("p", { className: "muted small", textContent: several ? t("Each profile's run is its own, never the same site twice at once. Each site that needs you is set aside, and the next one starts, as on your computer. Your plan's rules apply to each.") : t("Each site that needs you is set aside, and the next one starts, as on your computer. Your plan's rules apply.") }),
    go,
  );
}

/** "today at 2:00 AM", "tomorrow at 2:00 AM", or "Oct 18 at 2:00 AM", as the computer's Scheduled card says it. */
function whenOf(iso: string): string {
  const date = new Date(iso);
  const time = formatTime(date);
  const day = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d.toDateString();
  };
  if (date.toDateString() === day(0)) return t("today at {time}", { time });
  if (date.toDateString() === day(1)) return t("tomorrow at {time}", { time });
  return t("{day} at {time}", { day: formatDate(date, { month: "short", day: "numeric" }), time });
}

function drawSchedule(): void {
  const schedule = state?.remote ? state.schedule : null;
  scheduleCard.hidden = !schedule;
  if (!schedule || !state || !changed("schedule", { schedule, running: !!state.running, online: computerOnline })) return;
  const when = schedule.next ? t("Next run {when}.", { when: whenOf(schedule.next) }) : t("It doesn't start again by itself.");
  scheduleCard.replaceChildren(
    h("div", { className: "card-head" }, h("h2", { textContent: t("Schedule") })),
    h("p", { textContent: localize(schedule.what) }),
    h("p", { className: "muted", textContent: when }),
    ...(state.running || !computerOnline ? [] : [button(t("Run it now"), "secondary wide", async () => {
      await link.ask({ t: "scheduleNow" });
      say(t("The scheduled run started on your computer."));
    })]),
  );
}

function drawQuestions(list: readonly QuestionView[]): void {
  questionsCard.hidden = !list.length || !state?.remote;
  if (questionsCard.hidden || !changed("questions", list)) return;
  questionsCard.replaceChildren(
    h("div", { className: "card-head" }, h("h2", { textContent: t("Site questions") })),
    h("p", { className: "muted small", textContent: t("Questions sites asked that your profile has no answer for. Answer one, and that site's next run fills it in.") }),
    ...list.map((q) => {
      const field = questionField(q.question, q.control, q.options);
      return h("div", { className: "question" }, h("p", { className: "site", textContent: q.siteName }), field.el, button(t("Save"), "secondary", async () => {
        const answer = field.value();
        if (!answer) throw new Error(t("Choose or type an answer first."));
        await link.ask({ t: "question", site: q.site, question: q.question, answer });
        say(t("Saved. {site}'s next run uses it.", { site: q.siteName }));
      }));
    }),
  );
}

function drawLastRun(last: LastRunView | null): void {
  lastRunCard.hidden = !last;
  if (!last || !changed("lastRun", last)) return;
  lastRunCard.replaceChildren(
    h("div", { className: "card-head" }, h("h2", { textContent: t("Last YOLO run") })),
    h("p", { textContent: localize(last.summary) }),
    h("p", { className: "muted small", textContent: t("Ended {when}.", { when: whenOf(last.endedAt) }) }),
  );
}

function drawResults(list: readonly ResultView[]): void {
  resultsCard.hidden = !list.length;
  if (!list.length || !changed("results", list)) return;
  resultsCard.replaceChildren(
    h("div", { className: "card-head" }, h("h2", { textContent: t("Recent results") })),
    h("ul", { className: "results-list" }, ...list.map((r) => h("li", {}, h("div", { className: "result-head" }, h("span", { className: "site", textContent: r.site }), h("span", { className: `pill ${r.tone}`, textContent: localize(r.outcome) })), ...(r.said ? [h("p", { className: "muted small", textContent: r.said })] : []), h("p", { className: "muted small", textContent: formatDateTime(new Date(r.at), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) })))),
  );
}

/** Whether this browser can be told when a YOLO run finishes: Web Push, and on an iPhone only from the Home Screen. */
function pushPossible(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && (!isIos || standalone());
}

async function notifications(on: boolean): Promise<void> {
  if (!state) throw new Error(t("Wait for your computer to connect."));
  const registration = await navigator.serviceWorker.ready;
  if (!on) {
    await (await registration.pushManager.getSubscription())?.unsubscribe();
    await link.ask({ t: "push", subscription: null });
    say(t("Notifications are off."));
    return;
  }
  if ((await Notification.requestPermission()) !== "granted") throw new Error(t("Notifications are turned off for OneProfile in your phone's settings. Turn them on there first."));
  const old = await registration.pushManager.getSubscription();
  // A subscription made with another computer's key (a pair before) is made again with this one's.
  if (old) await old.unsubscribe();
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(state.push.key) });
  await link.ask({ t: "push", subscription: subscription.toJSON() as never });
  say(t("You'll be told here when a YOLO run finishes."));
}

function drawSettings(): void {
  const on = !!state?.push.on;
  if (!changed("settings", { on, ready: !!state, email: auth.email(), computer: link.current()?.computer.label, possible: pushPossible() })) return;
  const toggle = pushPossible()
    ? button(on ? t("Turn off notifications") : t("Notify me when a YOLO run finishes"), on ? "secondary wide" : "primary wide", () => notifications(!on), { disabled: !state })
    : h("p", { className: "muted small", textContent: isIos ? t("To be told when a YOLO run finishes, add OneProfile to your Home Screen and open it from there.") : t("This browser can't show OneProfile's notifications.") });
  settingsCard.replaceChildren(
    h("div", { className: "card-head" }, h("h2", { textContent: t("This phone") })),
    toggle,
    h("p", { className: "muted small", textContent: link.current()?.computer.label ? t("Signed in as {email}, paired with {computer}.", { email: auth.email() ?? "", computer: link.current()!.computer.label ?? "" }) : t("Signed in as {email}.", { email: auth.email() ?? "" }) }),
    languageField(),
    h("div", { className: "row end" }, button(t("Unpair"), "link danger", async () => {
      if (!confirm(t("Unpair this phone from your computer? It can't see or start runs until it's paired again."))) return;
      await link.unpair();
      state = null;
      say(t("Unpaired."));
      go("pair");
    }), button(t("Sign out"), "link", signOut)),
  );
}

/** The language picker, each language in its own words: chosen, it is kept on this phone and the page loads again in it. */
function languageField(): HTMLElement {
  const select = h("select", { name: "language" }, ...LANGUAGES.map(({ code, name }) => h("option", { value: code, textContent: name, lang: code, selected: code === language() })));
  select.addEventListener("change", () => {
    localStorage.setItem(LANGUAGE_KEY, select.value);
    location.reload();
  });
  return h("label", { className: "field inline" }, h("span", { textContent: t("Language") }), select);
}

async function signOut(): Promise<void> {
  link.stop();
  await auth.signOut();
  state = null;
  go("signin");
}

async function signedIn(): Promise<void> {
  notice = null;
  renderNotice();
  if (await link.load()) {
    go("home");
    link.start();
  } else go("pair");
}

function render(): void {
  renderHeader();
  if (screen !== "home") {
    for (const el of prompts.values()) el.remove();
    prompts.clear();
  }
  if (screen === "loading") main.replaceChildren(h("p", { className: "muted waiting", textContent: t("Opening…") }));
  else if (screen === "signin") renderSignIn();
  else if (screen === "code") renderCode();
  else if (screen === "pair") renderPair();
  else renderHome();
}

// Listened while in front; iOS stops a page's script once it's out of sight anyway.
document.addEventListener("visibilitychange", () => {
  if (screen !== "home") return;
  if (document.visibilityState === "visible") link.start();
  else link.stop();
});
// A code's wait counts down.
setInterval(() => {
  if (screen === "home" && state?.prompts.some((p) => p.until)) drawPrompts(state.prompts);
}, 1000);

if ("serviceWorker" in navigator) void navigator.serviceWorker.register("sw.js").catch(() => undefined);
document.title = CONFIG.environment === "prod" ? "OneProfile" : `OneProfile (${CONFIG.environment})`;
render();
void auth.load().then(() => (auth.signedIn() ? signedIn() : go("signin")), () => go("signin"));
