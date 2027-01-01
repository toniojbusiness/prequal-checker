import { t, tf, language, localize, tr } from "../shared/i18n";
import { PRIVACY_IN_SHORT } from "../shared/legalSummary";
import { PASSWORD_POLICY, passwordProblem } from "../shared/password";
import { type PlanAction, planStatus, termLines } from "../shared/plan";
import type { AccountDocument, Api, AuthView, GateView, PlanView, UpgradeView } from "../shared/types";
import { languagePicker } from "./language";
import { logo } from "./logo";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** The signed-out screen's form: its own state, while no step of the main process's is under way. */
type Form = "sign-in" | "sign-up" | "forgot";

/** What the trial or plan step says where GET /me answered nothing of the account. */
const PLAN_UNKNOWN = t("OneProfile's server didn't say what your account can do. Check your internet connection and try again.");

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
  const codeInput = () => h("input", { name: "code", className: "code-input", inputMode: "numeric", autocomplete: "one-time-code", maxLength: 6, pattern: "[0-9]{6}", placeholder: t("6-digit code"), required: true });
  const doc = (document: AccountDocument, text: string) => button("link", text, () => api.openAccountDocument(document));
  const documents = () => ({ terms: doc("terms", t("Terms of Service")), privacy: doc("privacy", t("Privacy Policy")) });
  const agreement = () => {
    const box = h("input", { type: "checkbox", name: "agree" });
    return { box, label: h("label", { className: "agree" }, box, h("span", {}, ...tf<Node>("I agree to the {terms} and {privacy}", documents()))) };
  };
  const problemBox = () => h("div", { className: "form-error", role: "alert", hidden: true });
  const say = (box: HTMLElement, text: string | null) => {
    box.hidden = !text;
    box.textContent = text ? localize(text) : "";
  };
  const switchTo = (next: Form) => () => {
    form = next;
    render(true);
  };
  /** A line under a form, with the link that goes to another: "New to OneProfile? Create account". */
  const other = (parts: Array<string | Node>) => h("p", { className: "gate-switch" }, ...parts);
  const goTo = (link: string, next: Form) => ({ link: button("link", link, switchTo(next)) });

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
    return auth?.notice ? [h("p", { className: "gate-notice", role: "status", textContent: localize(auth.notice) })] : [];
  }

  const emailOf = (el: HTMLFormElement) => (email = (el.elements.namedItem("email") as HTMLInputElement).value.trim());
  const valueOf = (el: HTMLFormElement, name: string) => (el.elements.namedItem(name) as HTMLInputElement).value;

  function signInForm(): HTMLElement {
    return stepForm({
      title: t("Sign in"),
      fields: [field(t("Email"), emailInput()), field(t("Password"), passwordInput(false))],
      aside: h("p", { className: "gate-aside" }, button("link", t("Forgot password?"), () => {
        const el = screen.querySelector<HTMLFormElement>(".gate-form");
        if (el) emailOf(el);
        switchTo("forgot")();
      })),
      submit: t("Sign in"),
      busy: t("Signing in…"),
      after: [other(tf<Node>("New to OneProfile? {link}", goTo(t("Create account"), "sign-up")))],
      check: (el) => (!emailOf(el) ? t("Enter your email address.") : !valueOf(el, "password") ? t("Enter your password.") : null),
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
    const codeProblem = () => (referral.trim() && !/^[A-HJ-KM-NP-Z2-9]{8}$/.test(referral.toUpperCase().replace(/[\s-]+/g, "")) ? t("A referral code is 8 letters and numbers, like K7Q2M9XD. Check it, or leave it empty.") : null);
    return stepForm({
      title: t("Create your account"),
      fields: [field(t("Email"), emailInput()), field(t("Password"), passwordInput(true), tr(PASSWORD_POLICY)), field(t("Referral code (optional)"), code, t("From a friend's OneProfile referral link.")), label],
      submit: t("Create account"),
      busy: t("Creating account…"),
      after: [other(tf<Node>("Already have an account? {link}", goTo(t("Sign in"), "sign-in")))],
      check: (el) => (!emailOf(el) ? t("Enter your email address.") : (passwordProblem(valueOf(el, "password")) ?? codeProblem() ?? (box.checked ? null : t("Tick the box to agree to the Terms of Service and Privacy Policy.")))),
      send: (el) => api.signUp(email, valueOf(el, "password"), box.checked, referral.trim()),
      done: (next) => {
        if (next.email) referral = "";
      },
    });
  }

  function forgotForm(): HTMLElement {
    return stepForm({
      title: t("Reset your password"),
      intro: t("We'll email you a code for choosing a new password."),
      fields: [field(t("Email"), emailInput())],
      submit: t("Send code"),
      busy: t("Sending…"),
      after: [h("p", { className: "gate-switch" }, button("link", t("Back to sign in"), switchTo("sign-in")))],
      check: (el) => (!emailOf(el) ? t("Enter your email address.") : null),
      send: () => api.forgotPassword(email),
    });
  }

  /** A step of the main process's: back to signing in ends it. */
  const cancel = () => h("p", { className: "gate-switch" }, button("link", t("Back to sign in"), () => {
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
        title: t("Choose a new password"),
        intro: step.sentTo ? t("We emailed a code to {email}. Enter it and choose a new password.", { email: step.sentTo }) : t("We emailed you a code. Enter it and choose a new password."),
        fields: [
          field(t("Code"), codeInput()),
          h("p", { className: "gate-resend" }, button("link", t("Send a new code"), () => void api.resendCode().then(showAuth, (err) => showProblem(cleanError(err))))),
          field(t("New password"), passwordInput(true), tr(PASSWORD_POLICY)),
        ],
        submit: t("Save password"),
        busy: t("Saving…"),
        after: [cancel()],
        check: (el) => (/^\d{6}$/.test(valueOf(el, "code").trim()) ? passwordProblem(valueOf(el, "password")) : t("Enter the 6-digit code from the email.")),
        send: (el) => api.resetPassword(valueOf(el, "code").trim(), valueOf(el, "password")),
        done: () => {
          email = step.email;
          form = "sign-in";
        },
      });
    }
    if (step.kind === "new-password") {
      return stepForm({
        title: t("Choose your password"),
        intro: t("Choose your own password for {email}.", { email: step.email }),
        fields: [field(t("New password"), passwordInput(true), tr(PASSWORD_POLICY))],
        submit: t("Save password"),
        busy: t("Saving…"),
        after: [cancel()],
        check: (el) => passwordProblem(valueOf(el, "password")),
        send: (el) => api.setNewPassword(valueOf(el, "password")),
      });
    }
    return stepForm({
      title: t("Enter your code"),
      intro: t("Enter the 6-digit code from your authenticator app."),
      fields: [field(t("Code"), codeInput())],
      submit: t("Verify"),
      busy: t("Verifying…"),
      after: [cancel()],
      check: (el) => (/^\d{6}$/.test(valueOf(el, "code").trim()) ? null : t("Enter the 6-digit code from your authenticator app.")),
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
    const out = button("link", t("Sign out"), () => {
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
    if (!current.problem) return [h("h2", { className: "gate-title", textContent: t("Checking your account…") }), note(t("This takes a moment."))];
    const again = button("primary gate-submit", t("Try again"), () => {
      again.disabled = true;
      again.textContent = t("Checking…");
      void api.checkGate().then(showGate, () => showGate(current));
    });
    return [h("h2", { className: "gate-title", textContent: t("Can't check your account") }), h("div", { className: "form-error", role: "alert", textContent: localize(current.problem) }), again];
  }

  function termsForm(): HTMLElement {
    const { box, label } = agreement();
    const submit = h("button", { className: "primary gate-submit", type: "submit", textContent: t("Continue") });
    const problem = problemBox();
    // What changed since the version the account accepted, where the screen knows it: both documents for Hard pull, the privacy policy alone otherwise.
    const changes = auth?.termsChanges ?? [];
    const changed = changes.map((change) => note(change === "site-outcomes"
      ? t("What's new: the app now tells OneProfile how each site's run ended, so broken sites get fixed. It sends the site and, for a failure, the reason with your details taken out. It never sends your profiles, emails or codes. To turn it off, use Help improve sites on the Account card.")
      : change === "welcome-offers"
      ? t("What's new: Welcome offers. If you turn it on, the app reads the emails stores send after its sign-ups and lists their discounts and codes. It reads them on your computer, and OneProfile can't see them.")
      : t("What's new: the Hard pull section. The app fills a bank's or store's credit application and stops before it is sent. You review it and submit it yourself. Each one you submit is a hard credit check.")));
    const title = changes.includes("hard-pull") ? t("We updated the Terms of Service and Privacy Policy") : changes.length ? t("We updated the Privacy Policy") : t("Accept the terms");
    const el = h("form", { className: "gate-form", noValidate: true }, h("h2", { className: "gate-title", textContent: title }), note(t("To go on, agree to the Terms of Service and Privacy Policy.")), ...changed, label, problem, submit);
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!box.checked) return say(problem, t("Tick the box to agree to the Terms of Service and Privacy Policy."));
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
    if (upgrade && !upgrade.open) return h("span", { className: "status-soon", textContent: upgrade.message ? localize(upgrade.message) : t("Subscriptions open soon") });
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
      b.setAttribute("aria-label", t("{action}: {detail}", { action: action.label, detail: action.detail }));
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
      const again = button("primary gate-submit", t("Try again"), () => {
        again.disabled = true;
        again.textContent = t("Checking…");
        askPlan(true);
      });
      return [h("h2", { className: "gate-title", textContent: t("Can't check your account") }), h("div", { className: "form-error", role: "alert", textContent: PLAN_UNKNOWN }), again];
    }
    const status = plan ? planStatus(plan) : null;
    if (!status) return [h("h2", { className: "gate-title", textContent: t("Checking your account…") }), note(t("This takes a moment."))];
    const panel = h("div", { className: `status ${status.tone}` }, h("div", { className: "status-head" }, h("p", { className: "status-title", textContent: status.title })), h("p", { className: "status-text", textContent: status.text }));
    const plans = status.actions.map((action) => upgradeButton(action, !welcome && action === status.actions.at(-1) ? "primary" : "secondary"));
    const said = upgradeSaid ? [h("p", { className: "gate-text", role: "status", textContent: localize(upgradeSaid) })] : [];
    // What a run is, under Run's button, as the Account card says it.
    const explained = status.note && plans.length ? [h("p", { className: "status-note", textContent: status.note })] : [];
    if (welcome) {
      const go = button("primary gate-submit", t("Start using OneProfile"), () => {
        go.disabled = true;
        void api.continueGate().then(showGate);
      });
      return [h("h2", { className: "gate-title", textContent: t("Welcome to OneProfile") }), panel, ...(plans.length ? [note(t("Subscribe now, or any time before your free sign-ups are used:")), h("div", { className: "gate-plans" }, ...plans, ...explained)] : []), ...said, go];
    }
    const again = button("secondary gate-submit", t("Check again"), () => {
      again.disabled = true;
      again.textContent = t("Checking…");
      upgradeSaid = null;
      askPlan(true);
    });
    const title = status.kind === "paused" ? t("Update your payment to go on") : status.kind === "disabled" ? t("This account is turned off") : t("Choose a plan to go on");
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
    if (auth && !auth.available) return [h("h2", { className: "gate-title", textContent: t("Sign in") }), note(t("This build of OneProfile has no account service to sign in to."))];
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
        h("header", { className: "gate-brand" }, logo(), h("h1", { className: "gate-name", textContent: "OneProfile" }), h("p", { className: "gate-tagline", textContent: t("Prequal checks and sign-ups, filled from your profile") })),
        h("section", { className: "gate-panel", ariaLabel: t("Your OneProfile account") }, ...parts),
        agreeing
          ? h("p", { className: "gate-terms" }, t("Your profile stays on this computer, encrypted."))
          : h("p", { className: "gate-terms" }, ...tf<Node>("Your profile stays on this computer, encrypted. By using OneProfile you agree to its {terms} and {privacy}.", documents())),
        ...inEnglish(),
        reportLine(),
        h("p", { className: "gate-terms gate-language" }, languagePicker(api, "theme language gate-language-picker")),
      ),
    );
    focusFirst();
  }

  /**
   * In a language but English: the terms and the privacy policy are binding in English, said so,
   * with the privacy policy's key points (its "In short") in the language, folded.
   */
  function inEnglish(): HTMLElement[] {
    if (language() === "en") return [];
    return [
      h("p", { className: "gate-terms gate-binding" }, t("The Terms of Service and Privacy Policy are in English, and the English text is the one that applies.")),
      h("details", { className: "gate-terms gate-summary" },
        h("summary", { textContent: t("The Privacy Policy in short") }),
        h("ul", {}, ...PRIVACY_IN_SHORT.map((point) => h("li", { textContent: tr(point) })))),
    ];
  }

  /** The way to Report a problem, under every step: signed out, or whatever the account needs. */
  function reportLine(): HTMLElement {
    const link = h("button", { className: "link", type: "button", textContent: t("Report a problem") });
    link.addEventListener("click", () => report(link));
    return h("p", { className: "gate-terms gate-report" }, ...tf<Node>("Something not working? {link}", { link }));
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
      screen.replaceChildren(h("div", { className: "gate-card" }, h("div", { className: "form-error", role: "alert", textContent: cleanError(err) }), h("p", { className: "gate-terms gate-language" }, languagePicker(api, "theme language gate-language-picker"))));
    },
  );
}
