import { PASSWORD_POLICY, passwordProblem } from "../shared/password";
import { type PlanAction, planStatus, termLines } from "../shared/plan";
import type { AccountDocument, Api, AuthView, GateView, PlanView, UpgradeView } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** The signed-out screen's form: its own state, while no step of the main process's is under way. */
type Form = "sign-in" | "sign-up" | "forgot";

const SVG = "http://www.w3.org/2000/svg";

/** What the trial or plan step says where GET /me answered nothing of the account. */
const PLAN_UNKNOWN = "OneProfile's server didn't say what your account can do. Check your internet connection and try again.";

/** OneProfile's mark: a profile's card, filled in. */
function logo(): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 48 48");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("gate-logo");
  const parts: Array<[string, Record<string, string>]> = [
    ["rect", { x: "0", y: "0", width: "48", height: "48", rx: "12", class: "gate-logo-tile" }],
    ["circle", { cx: "18", cy: "20", r: "5", class: "gate-logo-mark" }],
    ["path", { d: "M10 34c1.2-5 4.4-7.5 8-7.5s6.8 2.5 8 7.5", class: "gate-logo-line" }],
    ["path", { d: "M29 18h10M29 24h10M29 30h6", class: "gate-logo-line" }],
  ];
  for (const [tag, attributes] of parts) {
    const el = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
    svg.append(el);
  }
  return svg;
}

/**
 * The window until the app opens (GateView, src/main/api/accessGate.ts): OneProfile's name and
 * what it does, then Sign in and Create account (the sign-up's password rules and its required
 * terms checkbox, whose documents open in the browser), Forgot password, and the steps Cognito asks
 * for (a new password, an authenticator code, a reset's emailed code), each with its problem in
 * words. Signed in, what the account needs before the app: the backend asked, the terms to accept,
 * a trial or plan (the account's status and the buttons to Stripe's pages, Check again), or a new
 * account's trial, gone on from to the app. The sidebar and the stage are hidden and inert behind
 * it, and hold nothing of an account until `opened` is called, once: the main process refuses
 * them every account's data until then. Under every step, Report a problem (`report`). Passwords and codes go to the main process as they are
 * submitted, and are never kept here.
 */
export function initGate(api: Api, h: H, screen: HTMLElement, cleanError: (err: unknown) => string, opened: () => void, report: (from: HTMLElement) => void = () => undefined): void {
  let gate: GateView | null = null;
  let auth: AuthView | null = null;
  let plan: PlanView | null = null;
  let planFor: string | null = null;
  let upgrade: UpgradeView | null = null;
  let upgradeSaid: string | null = null;
  let form: Form = "sign-in";
  /** What the user typed that isn't secret, kept across a re-render: the email, and a friend's referral code. Never a password or a code. */
  let email = "";
  let referral = "";
  let rendered = "";
  let open = false;

  const note = (text: string) => h("p", { className: "gate-text", textContent: text });
  const button = (className: string, text: string, onClick: () => void, type: "button" | "submit" = "button") => {
    const b = h("button", { className, type, textContent: text });
    b.addEventListener("click", onClick);
    return b;
  };
  const field = (label: string, input: HTMLInputElement, hint?: string) => h("label", { className: "field" }, h("span", { textContent: label }), input, ...(hint ? [h("span", { className: "field-hint", textContent: hint })] : []));
  const emailInput = () => h("input", { name: "email", type: "email", value: email, autocomplete: "username", spellcheck: false, required: true });
  const passwordInput = (fresh: boolean) => h("input", { name: "password", type: "password", autocomplete: fresh ? "new-password" : "current-password", required: true });
  const codeInput = () => h("input", { name: "code", className: "code-input", inputMode: "numeric", autocomplete: "one-time-code", maxLength: 6, pattern: "[0-9]{6}", placeholder: "6-digit code", required: true });
  const doc = (document: AccountDocument, text: string) => button("link", text, () => api.openAccountDocument(document));
  const agreement = () => {
    const box = h("input", { type: "checkbox", name: "agree" });
    return { box, label: h("label", { className: "agree" }, box, h("span", {}, "I agree to the ", doc("terms", "Terms of Service"), " and ", doc("privacy", "Privacy Policy"))) };
  };
  const problemBox = () => h("div", { className: "form-error", role: "alert", hidden: true });
  const say = (box: HTMLElement, text: string | null) => {
    box.hidden = !text;
    box.textContent = text ?? "";
  };
  const switchTo = (next: Form) => () => {
    form = next;
    render(true);
  };
  /** A line under a form, with the link that goes to another: "New to OneProfile? Create account". */
  const other = (text: string, link: string, next: Form) => h("p", { className: "gate-switch" }, `${text} `, button("link", link, switchTo(next)));

  /**
   * A form that sends `send`'s request: its button busy meanwhile, a problem shown in it. `check`
   * says what is missing before anything is sent.
   */
  function stepForm(parts: { title: string; intro?: string; fields: HTMLElement[]; submit: string; busy: string; aside?: HTMLElement; after?: HTMLElement[]; check?: (el: HTMLFormElement) => string | null; send: (el: HTMLFormElement) => Promise<AuthView>; done?: (next: AuthView) => void; failed?: (el: HTMLFormElement) => void }): HTMLFormElement {
    const submit = h("button", { className: "primary gate-submit", type: "submit", textContent: parts.submit });
    const problem = problemBox();
    const el = h(
      "form",
      { className: "gate-form", noValidate: true },
      h("h2", { className: "gate-title", textContent: parts.title }),
      ...(parts.intro ? [note(parts.intro)] : []),
      ...notices(),
      ...parts.fields,
      ...(parts.aside ? [parts.aside] : []),
      problem,
      submit,
      ...(parts.after ?? []),
    );
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      for (const notice of el.querySelectorAll(".gate-notice")) notice.remove();
      const missing = parts.check?.(el) ?? null;
      say(problem, missing);
      if (missing) return;
      submit.disabled = true;
      submit.textContent = parts.busy;
      parts.send(el).then(
        (next) => {
          parts.done?.(next);
          showAuth(next);
        },
        (err) => {
          submit.disabled = false;
          submit.textContent = parts.submit;
          say(problem, cleanError(err));
          parts.failed?.(el);
        },
      );
    });
    return el;
  }

  /** What the last step said that no form shows: a password changed, a sign-in that ended. */
  function notices(): HTMLElement[] {
    return auth?.notice ? [h("p", { className: "gate-notice", role: "status", textContent: auth.notice })] : [];
  }

  const emailOf = (el: HTMLFormElement) => (email = (el.elements.namedItem("email") as HTMLInputElement).value.trim());
  const valueOf = (el: HTMLFormElement, name: string) => (el.elements.namedItem(name) as HTMLInputElement).value;

  function signInForm(): HTMLElement {
    return stepForm({
      title: "Sign in",
      fields: [field("Email", emailInput()), field("Password", passwordInput(false))],
      aside: h("p", { className: "gate-aside" }, button("link", "Forgot password?", () => {
        const el = screen.querySelector<HTMLFormElement>(".gate-form");
        if (el) emailOf(el);
        switchTo("forgot")();
      })),
      submit: "Sign in",
      busy: "Signing in…",
      after: [other("New to OneProfile?", "Create account", "sign-up")],
      check: (el) => (!emailOf(el) ? "Enter your email address." : !valueOf(el, "password") ? "Enter your password." : null),
      send: (el) => api.signIn(email, valueOf(el, "password")),
      // A wrong password is typed again, from empty.
      failed: (el) => {
        const password = el.elements.namedItem("password") as HTMLInputElement;
        password.value = "";
        password.focus();
      },
    });
  }

  function signUpForm(): HTMLElement {
    const { box, label } = agreement();
    // A friend's code, from their referral link's page: 8 letters and numbers, entered once the account is made.
    const code = h("input", { name: "referral", value: referral, autocomplete: "off", spellcheck: false, maxLength: 12, placeholder: "K7Q2M9XD" });
    code.addEventListener("input", () => (referral = code.value));
    const codeProblem = () => (referral.trim() && !/^[A-HJ-KM-NP-Z2-9]{8}$/.test(referral.toUpperCase().replace(/[\s-]+/g, "")) ? "A referral code is 8 letters and numbers, like K7Q2M9XD. Check it, or leave it empty." : null);
    return stepForm({
      title: "Create your account",
      fields: [field("Email", emailInput()), field("Password", passwordInput(true), PASSWORD_POLICY), field("Referral code (optional)", code, "From a friend's OneProfile referral link."), label],
      submit: "Create account",
      busy: "Creating account…",
      after: [other("Already have an account?", "Sign in", "sign-in")],
      check: (el) => (!emailOf(el) ? "Enter your email address." : (passwordProblem(valueOf(el, "password")) ?? codeProblem() ?? (box.checked ? null : "Tick the box to agree to the Terms of Service and Privacy Policy."))),
      send: (el) => api.signUp(email, valueOf(el, "password"), box.checked, referral.trim()),
      done: (next) => {
        if (next.email) referral = "";
      },
    });
  }

  function forgotForm(): HTMLElement {
    return stepForm({
      title: "Reset your password",
      intro: "We'll email you a code for choosing a new password.",
      fields: [field("Email", emailInput())],
      submit: "Send code",
      busy: "Sending…",
      after: [h("p", { className: "gate-switch" }, button("link", "Back to sign in", switchTo("sign-in")))],
      check: (el) => (!emailOf(el) ? "Enter your email address." : null),
      send: () => api.forgotPassword(email),
    });
  }

  /** A step of the main process's: back to signing in ends it. */
  const cancel = () => h("p", { className: "gate-switch" }, button("link", "Back to sign in", () => {
    void api.cancelAuth().then((next) => {
      form = "sign-in";
      showAuth(next);
    });
  }));

  function stepFormFor(current: AuthView): HTMLElement | null {
    const step = current.step;
    if (!step) return null;
    if (step.kind === "reset-password") {
      return stepForm({
        title: "Choose a new password",
        intro: `${step.sentTo ? `We emailed a code to ${step.sentTo}.` : "We emailed you a code."} Enter it and choose a new password.`,
        fields: [
          field("Code", codeInput()),
          h("p", { className: "gate-resend" }, button("link", "Send a new code", () => void api.resendCode().then(showAuth, (err) => showProblem(cleanError(err))))),
          field("New password", passwordInput(true), PASSWORD_POLICY),
        ],
        submit: "Save password",
        busy: "Saving…",
        after: [cancel()],
        check: (el) => (/^\d{6}$/.test(valueOf(el, "code").trim()) ? passwordProblem(valueOf(el, "password")) : "Enter the 6-digit code from the email."),
        send: (el) => api.resetPassword(valueOf(el, "code").trim(), valueOf(el, "password")),
        done: () => {
          email = step.email;
          form = "sign-in";
        },
      });
    }
    if (step.kind === "new-password") {
      return stepForm({
        title: "Choose your password",
        intro: `Choose your own password for ${step.email}.`,
        fields: [field("New password", passwordInput(true), PASSWORD_POLICY)],
        submit: "Save password",
        busy: "Saving…",
        after: [cancel()],
        check: (el) => passwordProblem(valueOf(el, "password")),
        send: (el) => api.setNewPassword(valueOf(el, "password")),
      });
    }
    return stepForm({
      title: "Enter your code",
      intro: "Enter the 6-digit code from your authenticator app.",
      fields: [field("Code", codeInput())],
      submit: "Verify",
      busy: "Verifying…",
      after: [cancel()],
      check: (el) => (/^\d{6}$/.test(valueOf(el, "code").trim()) ? null : "Enter the 6-digit code from your authenticator app."),
      send: (el) => api.submitMfaCode(valueOf(el, "code").trim()),
    });
  }

  /** A problem no form shows (a new code that couldn't be sent): at the panel's end. */
  function showProblem(text: string): void {
    screen.querySelector(".gate-act-error")?.remove();
    screen.querySelector(".gate-panel")?.append(h("div", { className: "form-error gate-act-error", role: "alert", textContent: text }));
  }

  /** The signed-in account, over what it needs, with Sign out. */
  function accountRow(): HTMLElement {
    const out = button("link", "Sign out", () => {
      out.disabled = true;
      api.signOut().then(
        (next) => {
          form = "sign-in";
          showAuth(next);
        },
        (err) => {
          out.disabled = false;
          showProblem(cleanError(err));
        },
      );
    });
    return h("p", { className: "gate-account" }, h("span", { className: "gate-email", textContent: auth?.email ?? "", title: auth?.email ?? "" }), out);
  }

  /** The backend being asked whether the account may use the app, or, unreachable past the day, why it can't be, with Try again. */
  function checking(current: GateView): HTMLElement[] {
    if (!current.problem) return [h("h2", { className: "gate-title", textContent: "Checking your account…" }), note("This takes a moment.")];
    const again = button("primary gate-submit", "Try again", () => {
      again.disabled = true;
      again.textContent = "Checking…";
      void api.checkGate().then(showGate, () => showGate(current));
    });
    return [h("h2", { className: "gate-title", textContent: "Can't check your account" }), h("div", { className: "form-error", role: "alert", textContent: current.problem }), again];
  }

  function termsForm(): HTMLElement {
    const { box, label } = agreement();
    const submit = h("button", { className: "primary gate-submit", type: "submit", textContent: "Continue" });
    const problem = problemBox();
    const el = h("form", { className: "gate-form", noValidate: true }, h("h2", { className: "gate-title", textContent: "Accept the terms" }), note("To go on, agree to the Terms of Service and Privacy Policy."), label, problem, submit);
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!box.checked) return say(problem, "Tick the box to agree to the Terms of Service and Privacy Policy.");
      submit.disabled = true;
      api.acceptTerms().then(
        (next) => {
          auth = next;
          void api.checkGate().then(showGate);
        },
        (err) => {
          submit.disabled = false;
          say(problem, cleanError(err));
        },
      );
    });
    return el;
  }

  /**
   * A Subscribe, Upgrade, Resubscribe, Fix payment or Manage button: Stripe's page, opened in the
   * browser by the main process (UpgradeService). In a build with no backend, what it says in its
   * place ("Subscriptions open soon").
   */
  function upgradeButton(action: PlanAction, kind: "primary" | "secondary"): HTMLElement {
    if (upgrade && !upgrade.open) return h("span", { className: "status-soon", textContent: upgrade.message ?? "Subscriptions open soon" });
    const b = button(`${kind} gate-plan`, action.label, () => {
      if (!upgrade?.open) return;
      b.disabled = true;
      api.startUpgrade(action.kind, action.plan, action.interval).then(
        (next) => {
          upgrade = next;
          upgradeSaid = next.message;
          render(true);
        },
        (err) => {
          upgradeSaid = cleanError(err);
          render(true);
        },
      );
    });
    if (action.detail) {
      b.title = action.detail;
      b.setAttribute("aria-label", `${action.label}: ${action.detail}`);
    }
    // Its name over its price and what it covers, as the Account card's.
    const at = action.kind === "subscribe" && action.plan ? action.label.indexOf(" · ") : -1;
    if (at > 0) b.replaceChildren(h("span", { className: "plan-name", textContent: action.label.slice(0, at) }), ...termLines(action.label.slice(at + 3)).map((line) => h("span", { className: "plan-terms", textContent: line })));
    b.disabled = !upgrade?.open;
    return b;
  }

  /**
   * The account's trial or plan, before the app: what it is, what it means, and the buttons that
   * help. `welcome`, a new account's trial (its sign-ups left) with the plans to choose from and
   * Continue; otherwise
   * an account that may not use the app now, with Check again once Stripe's page is done.
   */
  function planStep(welcome: boolean): HTMLElement[] {
    // GET /me answered nothing of the account (offline, say): why, with Try again, not a wait that never ends.
    if (plan?.state === "unknown") {
      const again = button("primary gate-submit", "Try again", () => {
        again.disabled = true;
        again.textContent = "Checking…";
        askPlan(true);
      });
      return [h("h2", { className: "gate-title", textContent: "Can't check your account" }), h("div", { className: "form-error", role: "alert", textContent: PLAN_UNKNOWN }), again];
    }
    const status = plan ? planStatus(plan) : null;
    if (!status) return [h("h2", { className: "gate-title", textContent: "Checking your account…" }), note("This takes a moment.")];
    const panel = h("div", { className: `status ${status.tone}` }, h("div", { className: "status-head" }, h("p", { className: "status-title", textContent: status.title })), h("p", { className: "status-text", textContent: status.text }));
    const plans = status.actions.map((action) => upgradeButton(action, !welcome && action === status.actions.at(-1) ? "primary" : "secondary"));
    const said = upgradeSaid ? [h("p", { className: "gate-text", role: "status", textContent: upgradeSaid })] : [];
    // What a run is, under Run's button, as the Account card says it.
    const explained = status.note && plans.length ? [h("p", { className: "status-note", textContent: status.note })] : [];
    if (welcome) {
      const go = button("primary gate-submit", "Start using OneProfile", () => {
        go.disabled = true;
        void api.continueGate().then(showGate);
      });
      return [h("h2", { className: "gate-title", textContent: "Welcome to OneProfile" }), panel, ...(plans.length ? [note("Subscribe now, or any time before your free sign-ups are used:"), h("div", { className: "gate-plans" }, ...plans, ...explained)] : []), ...said, go];
    }
    const again = button("secondary gate-submit", "Check again", () => {
      again.disabled = true;
      again.textContent = "Checking…";
      upgradeSaid = null;
      askPlan(true);
    });
    const title = status.kind === "paused" ? "Update your payment to go on" : status.kind === "disabled" ? "This account is turned off" : "Choose a plan to go on";
    return [h("h2", { className: "gate-title", textContent: title }), panel, ...(plans.length ? [h("div", { className: "gate-plans" }, ...plans, ...explained)] : []), ...said, again];
  }

  /** Asks the backend for the account's plan (GET /me), which also tells the gate (the main process follows every answer). */
  function askPlan(force = false): void {
    const email = auth?.email ?? null;
    if (!email || (!force && planFor === email)) return;
    planFor = email;
    void api.getPlan().then((next) => {
      if (auth?.email !== email) return;
      if (next.state !== "unknown" || !plan) plan = next;
      render(true);
      if (force) void api.checkGate().then(showGate);
    });
    if (!upgrade) void api.getUpgrade().then((next) => {
      upgrade = next;
      render(true);
    });
  }

  /** The panel's contents for the gate and account now. */
  function contents(): HTMLElement[] {
    const current = gate!;
    if (auth && !auth.available) return [h("h2", { className: "gate-title", textContent: "Sign in" }), note("This build of OneProfile has no account service to sign in to.")];
    if (current.state === "signed-out" || !auth?.email) {
      const step = auth ? stepFormFor(auth) : null;
      return [step ?? (form === "sign-up" ? signUpForm() : form === "forgot" ? forgotForm() : signInForm())];
    }
    const parts = current.state === "terms" ? [termsForm()] : current.state === "plan" || current.state === "welcome" ? planStep(current.state === "welcome") : checking(current);
    return [accountRow(), ...parts];
  }

  /**
   * The screen for the gate now; the same again (a push that changes nothing) is left as it is, a
   * form being typed in too. `force` draws it anew: a form chosen, an answer come.
   */
  function render(force = false): void {
    if (!gate || !auth) return;
    if (gate.state === "plan" || gate.state === "welcome") askPlan();
    const key = JSON.stringify([gate, auth.email, auth.step, auth.notice, form]);
    if (!force && key === rendered) return;
    rendered = key;
    const parts = contents();
    // A form with its own box to agree to the terms (creating an account, new terms) isn't told of them twice.
    const agreeing = parts.some((part) => part.querySelector("input[type=checkbox]"));
    screen.replaceChildren(
      h(
        "div",
        { className: "gate-card" },
        h("header", { className: "gate-brand" }, logo(), h("h1", { className: "gate-name", textContent: "OneProfile" }), h("p", { className: "gate-tagline", textContent: "Prequal checks and sign-ups, filled from your profile" })),
        h("section", { className: "gate-panel", ariaLabel: "Your OneProfile account" }, ...parts),
        agreeing
          ? h("p", { className: "gate-terms" }, "Your profile stays on this computer, encrypted.")
          : h("p", { className: "gate-terms" }, "Your profile stays on this computer, encrypted. By using OneProfile you agree to its ", doc("terms", "Terms of Service"), " and ", doc("privacy", "Privacy Policy"), "."),
        reportLine(),
      ),
    );
    focusFirst();
  }

  /** The way to Report a problem, under every step: signed out, or whatever the account needs. */
  function reportLine(): HTMLElement {
    const link = h("button", { className: "link", type: "button", textContent: "Report a problem" });
    link.addEventListener("click", () => report(link));
    return h("p", { className: "gate-terms gate-report" }, "Something not working? ", link);
  }

  /** The first field still empty, where the user goes on typing. */
  function focusFirst(): void {
    const empty = [...screen.querySelectorAll<HTMLInputElement>("input:not([type=checkbox])")].find((input) => !input.value);
    (empty ?? screen.querySelector<HTMLInputElement>("input") ?? screen.querySelector<HTMLButtonElement>(".gate-submit"))?.focus();
  }

  function showAuth(next: AuthView): void {
    if (next.email !== auth?.email) {
      plan = null;
      planFor = null;
      upgradeSaid = null;
    }
    auth = next;
    if (next.lastEmail && !email) email = next.lastEmail;
    if (next.step) form = "sign-in";
    render();
  }

  function showGate(next: GateView): void {
    gate = next;
    const shut = next.state !== "open";
    screen.hidden = !shut;
    // The app behind it shows nothing, and takes no clicks, keys or focus, while the screen does.
    for (const behind of document.querySelectorAll<HTMLElement>(".sidebar, .stage")) {
      behind.hidden = shut;
      behind.inert = shut;
    }
    if (!shut) {
      rendered = "";
      if (!open) {
        open = true;
        opened();
      }
      return;
    }
    render();
  }

  api.onGate(showGate);
  api.onAuth(showAuth);
  // The plan as the backend said it after a request was refused (403 account_expired, say).
  api.onPlan((next) => {
    if (!auth?.email) return;
    plan = next;
    render(true);
  });
  void Promise.all([api.getAuth(), api.getGate()]).then(
    ([firstAuth, firstGate]) => {
      auth = firstAuth;
      if (firstAuth.lastEmail) email = firstAuth.lastEmail;
      showGate(firstGate);
    },
    (err) => {
      screen.hidden = false;
      screen.replaceChildren(h("div", { className: "gate-card" }, h("div", { className: "form-error", role: "alert", textContent: cleanError(err) })));
    },
  );
}
