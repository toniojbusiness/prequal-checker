import { PASSWORD_POLICY, passwordProblem } from "../shared/password";
import { countdown, type PlanAction, type PlanStatus, planStatus } from "../shared/plan";
import type { AccountDocument, Api, AuthView, BackendStatus, DeviceRow, DevicesView, PlanView, ProfileClaimView, SessionView, UpgradeView } from "../shared/types";
import { computerName } from "./session";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** The signed-out card's form, when it shows one: its own state, as a step of the main process's isn't under way. */
type Form = "none" | "sign-in" | "sign-up" | "forgot";

/**
 * The Account card: the OneProfile account (docs/aws-architecture.md, "Signing in"). Signed out,
 * Sign in and Create account, and their forms: the sign-up's with the password policy and the
 * required terms checkbox, whose documents open in the browser; then the steps Cognito asks for
 * (the emailed code, a new password, an authenticator code). Signed in, it folds to the account's
 * email, its status (the trial with its time left, counted down, or "Pro plan · renews Nov 13"),
 * this computer among the account's ("This computer · 1 of 2 computers", Manage), and the backend's
 * status line, with Sign out. It opens for what the account or this computer needs: a payment that
 * failed, a trial or plan that ended, an account turned off (each with what it means, and the one
 * button that helps); the code emailed to add this computer, or, with the plan's computers all in
 * use, the list to remove one from (removing asks first, saying what it does).
 *
 * All of it only explains what the backend answered (GET /me, and the refusals it pushes): the
 * backend decides what the account may do, and nothing here gates or unlocks anything. Asked again
 * at each start and sign-in, after a refused request, when the trial or the payment's grace runs
 * out, as the window comes back, and every 15 minutes. While another computer has the
 * account's session and its screen is closed, a line says which, with the link that opens the
 * screen again (session.ts). Passwords and codes go to the main process as they are submitted, and
 * are never kept here. `onPlan` is told each plan the card learns, null
 * signed out: the owner's Admin view (admin.ts) is offered from it.
 */
/** A status's colour, as the card's pill shows it. */
const PILL: Record<PlanStatus["tone"], string> = { info: "running", ok: "submitted", warn: "needs-user", danger: "failed" };

export function initAccount(api: Api, h: H, card: HTMLElement, cleanError: (err: unknown) => string, onPlan: (plan: PlanView | null) => void = () => undefined): { refresh(): Promise<void> } {
  const pill = card.querySelector<HTMLElement>("#account-state")!;
  const body = card.querySelector<HTMLElement>("#account-body")!;
  const signOut = card.querySelector<HTMLButtonElement>("#account-sign-out")!;
  let view: AuthView | null = null;
  let form: Form = "none";
  /** What the user typed that isn't secret, kept across a re-render: the email. Never a password or a code. */
  let email = "";
  let status: BackendStatus | null = null;
  let statusFor: string | null = null;
  /** The plan as the backend last said it, for the account and terms it was asked with; each ask or push numbered, so a late answer can't replace a newer one. */
  let plan: PlanView | null = null;
  let planFor: string | null = null;
  let planAsk = 0;
  let planAskedAt = 0;
  /** The end (a trial's, a grace's) the backend was asked about again, once it passed. */
  let endAsked: number | null = null;
  /** Whether the Subscribe, Upgrade, Fix payment and Manage buttons can do anything, and what one said when pressed (Stripe's page opened). */
  let upgrade: UpgradeView | null = null;
  let upgradeSaid: string | null = null;
  /** This computer among the account's, for the account it was asked for; asks numbered as the plan's are. */
  let devices: DevicesView | null = null;
  let devicesFor: string | null = null;
  let devicesAsk = 0;
  let devicesAskedAt = 0;
  /** The account's computers opened (Manage), and the one whose removal is being confirmed. */
  let managing = false;
  let confirming: string | null = null;
  /** Whether the profile the last run was for is on the plan, as the backend said. */
  let claim: ProfileClaimView | null = null;
  /** The account's session as this computer stands with it, and the notice it last showed, said once. */
  let session: SessionView | null = null;
  let sessionNotice: string | null = null;

  const note = (text: string) => h("p", { className: "account-note", textContent: text });
  const button = (className: string, text: string, onClick: () => void) => {
    const b = h("button", { className, type: "button", textContent: text });
    b.addEventListener("click", onClick);
    return b;
  };
  const field = (label: string, input: HTMLInputElement, hint?: string) => h("label", { className: "field wide" }, h("span", { textContent: label }), input, ...(hint ? [h("span", { className: "field-hint", textContent: hint })] : []));
  const emailInput = () => h("input", { name: "email", type: "email", value: email, autocomplete: "username", spellcheck: false, required: true });
  const passwordInput = (fresh: boolean) => h("input", { name: "password", type: "password", autocomplete: fresh ? "new-password" : "current-password", required: true });
  const codeInput = () => h("input", { name: "code", className: "code-input", inputMode: "numeric", autocomplete: "one-time-code", maxLength: 6, pattern: "[0-9]{6}", placeholder: "6-digit code", required: true });
  const doc = (document: AccountDocument, text: string) => button("link", text, () => api.openAccountDocument(document));
  const agreement = () => {
    const box = h("input", { type: "checkbox", name: "agree" });
    return { box, label: h("label", { className: "agree" }, box, h("span", {}, "I agree to the ", doc("terms", "Terms of Service"), " and ", doc("privacy", "Privacy Policy"))) };
  };

  /**
   * A form that sends `submit`'s request: its button busy meanwhile, a problem shown under it.
   * `check` says what is missing before anything is sent.
   */
  function stepForm(parts: { fields: HTMLElement[]; submit: string; busy: string; side?: HTMLElement; check?: () => string | null; send: () => Promise<AuthView>; done?: (next: AuthView) => void; failed?: () => void }): HTMLFormElement {
    const submit = h("button", { className: "primary", type: "submit", textContent: parts.submit });
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const cancel = button("secondary", "Cancel", () => void act(() => api.cancelAuth(), () => (form = "none")));
    const el = h("form", { className: "account-form", noValidate: true }, ...parts.fields, problem, h("div", { className: "account-actions" }, ...(parts.side ? [parts.side] : []), cancel, submit));
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      // What the last step said ("A new code is on its way") is over once the user goes on.
      for (const notice of body.querySelectorAll(".account-notice, .account-act-error")) notice.remove();
      const missing = parts.check?.() ?? null;
      problem.hidden = !missing;
      problem.textContent = missing ?? "";
      if (missing) return;
      submit.disabled = true;
      cancel.disabled = true;
      submit.textContent = parts.busy;
      pill.textContent = parts.busy.replace(/…$/, "");
      pill.className = "pill running";
      parts.send().then(
        (next) => {
          parts.done?.(next);
          show(next);
        },
        (err) => {
          submit.disabled = false;
          cancel.disabled = false;
          submit.textContent = parts.submit;
          problem.hidden = false;
          problem.textContent = cleanError(err);
          parts.failed?.();
          renderPill();
        },
      );
    });
    return el;
  }

  /** Runs a request that needs no form (resend, sign out), showing its problem at the card's end. */
  async function act(work: () => Promise<AuthView>, done?: (next: AuthView) => void): Promise<void> {
    body.querySelector(".account-act-error")?.remove();
    try {
      const next = await work();
      done?.(next);
      show(next);
    } catch (err) {
      body.append(h("div", { className: "form-error account-act-error", role: "alert", textContent: cleanError(err) }));
    }
  }

  const emailOf = (el: HTMLFormElement) => (email = (el.elements.namedItem("email") as HTMLInputElement).value.trim());
  const valueOf = (el: HTMLFormElement, name: string) => (el.elements.namedItem(name) as HTMLInputElement).value;

  function signInForm(): HTMLElement {
    const fields = [field("Email", emailInput()), field("Password", passwordInput(false))];
    const el: HTMLFormElement = stepForm({
      fields,
      submit: "Sign in",
      busy: "Signing in…",
      side: button("link", "Forgot password?", () => {
        emailOf(el);
        form = "forgot";
        render();
      }),
      check: () => (!emailOf(el) ? "Enter your email address." : !valueOf(el, "password") ? "Enter your password." : null),
      send: () => api.signIn(email, valueOf(el, "password")),
      done: () => (form = "none"),
      // A wrong password is typed again, from empty.
      failed: () => {
        const password = el.elements.namedItem("password") as HTMLInputElement;
        password.value = "";
        password.focus();
      },
    });
    return el;
  }

  function signUpForm(): HTMLElement {
    const { box, label } = agreement();
    const el: HTMLFormElement = stepForm({
      fields: [field("Email", emailInput()), field("Password", passwordInput(true), PASSWORD_POLICY), label],
      submit: "Create account",
      busy: "Creating account…",
      check: () => (!emailOf(el) ? "Enter your email address." : (passwordProblem(valueOf(el, "password")) ?? (box.checked ? null : "Tick the box to agree to the Terms of Service and Privacy Policy."))),
      send: () => api.signUp(email, valueOf(el, "password"), box.checked),
      done: () => (form = "none"),
    });
    return el;
  }

  function forgotForm(): HTMLElement {
    const el: HTMLFormElement = stepForm({
      fields: [note("We'll email you a code for choosing a new password."), field("Email", emailInput())],
      submit: "Send code",
      busy: "Sending…",
      check: () => (!emailOf(el) ? "Enter your email address." : null),
      send: () => api.forgotPassword(email),
      done: () => (form = "none"),
    });
    return el;
  }

  const sentTo = (to: string | null) => (to ? `We emailed a code to ${to}.` : "We emailed you a code.");
  /** The code's field, with the link that emails it again under it. */
  const codeField = () => [field("Code", codeInput()), h("p", { className: "account-resend" }, button("link", "Send a new code", () => void act(() => api.resendCode())))];

  function stepFormFor(current: AuthView): HTMLElement | null {
    const step = current.step;
    if (!step) return null;
    let el: HTMLFormElement;
    if (step.kind === "confirm-sign-up") {
      el = stepForm({
        fields: [note(`${sentTo(step.sentTo)} Enter it to confirm your email.`), ...codeField()],
        submit: "Confirm",
        busy: "Confirming…",
        check: () => (/^\d{6}$/.test(valueOf(el, "code").trim()) ? null : "Enter the 6-digit code from the email."),
        send: () => api.confirmSignUp(valueOf(el, "code").trim()),
        // Confirmed: signing in finishes it.
        done: () => {
          email = step.email;
          form = "sign-in";
        },
      });
    } else if (step.kind === "reset-password") {
      el = stepForm({
        fields: [note(`${sentTo(step.sentTo)} Enter it and choose a new password.`), ...codeField(), field("New password", passwordInput(true), PASSWORD_POLICY)],
        submit: "Save password",
        busy: "Saving…",
        check: () => (/^\d{6}$/.test(valueOf(el, "code").trim()) ? passwordProblem(valueOf(el, "password")) : "Enter the 6-digit code from the email."),
        send: () => api.resetPassword(valueOf(el, "code").trim(), valueOf(el, "password")),
        done: () => {
          email = step.email;
          form = "sign-in";
        },
      });
    } else if (step.kind === "new-password") {
      el = stepForm({
        fields: [note(`Choose your own password for ${step.email}.`), field("New password", passwordInput(true), PASSWORD_POLICY)],
        submit: "Save password",
        busy: "Saving…",
        check: () => passwordProblem(valueOf(el, "password")),
        send: () => api.setNewPassword(valueOf(el, "password")),
      });
    } else {
      el = stepForm({
        fields: [note("Enter the 6-digit code from your authenticator app."), field("Code", codeInput())],
        submit: "Verify",
        busy: "Verifying…",
        check: () => (/^\d{6}$/.test(valueOf(el, "code").trim()) ? null : "Enter the 6-digit code from your authenticator app."),
        send: () => api.submitMfaCode(valueOf(el, "code").trim()),
      });
    }
    return el;
  }

  function termsForm(): HTMLElement {
    const { box, label } = agreement();
    const submit = h("button", { className: "primary", type: "submit", textContent: "Continue" });
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const el = h("form", { className: "account-form", noValidate: true }, note("To go on, agree to the Terms of Service and Privacy Policy."), label, problem, h("div", { className: "account-actions" }, submit));
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!box.checked) {
        problem.hidden = false;
        problem.textContent = "Tick the box to agree to the Terms of Service and Privacy Policy.";
        return;
      }
      submit.disabled = true;
      api.acceptTerms().then(show, (err) => {
        submit.disabled = false;
        problem.hidden = false;
        problem.textContent = cleanError(err);
      });
    });
    return el;
  }

  /** Asks the backend for the plan, for the card's status. */
  function askPlan(): void {
    const ask = ++planAsk;
    planAskedAt = Date.now();
    void api.getPlan().then((next) => showPlan(next, ask));
  }

  /** The plan as the backend said it; offline ("unknown" for an account it said something of), what it said last stands. */
  function showPlan(next: PlanView, ask = ++planAsk): void {
    if (ask !== planAsk) return;
    // Stripe's page said to wait for the plan here: once it shows, that's said.
    if (upgradeSaid && plan && next.state !== "unknown" && (next.state !== plan.state || next.plan !== plan.plan || next.periodEnd !== plan.periodEnd || next.cancelAtPeriodEnd !== plan.cancelAtPeriodEnd)) upgradeSaid = null;
    if (next.state !== "unknown" || !plan) plan = next;
    onPlan(plan);
    if (view?.email) render();
  }

  /** The account's status: null until the backend says, or while the terms are to accept. */
  function accountStatus(): PlanStatus | null {
    return plan && planStatus(plan);
  }

  /** The panel's parts: a title with the time left, what it means, and what to do. */
  function panel(tone: PlanStatus["tone"], title: string, until: number | null, ...rest: HTMLElement[]): HTMLElement {
    const left = until === null ? [] : [h("span", { className: "status-left", textContent: countdown(until) })];
    if (left[0]) left[0].dataset.until = String(until);
    return h("div", { className: `status ${tone}` }, h("div", { className: "status-head" }, h("p", { className: "status-title", textContent: title }), ...left), ...rest);
  }
  const panelText = (text: string) => h("p", { className: "status-text", textContent: text });

  /** The account's status: a line in the folded card for a paid plan (with Manage), or a panel saying what it means and what to do. */
  function statusElement(screen: PlanStatus): HTMLElement {
    if (screen.line) {
      const manage = screen.actions.map((action) => upgradeButton(action, "link"));
      return h("div", { className: "account-plan-row" }, h("p", { className: "account-plan", textContent: `${screen.title} · ${screen.text}` }), ...manage);
    }
    const buttons = screen.actions.map((action, i) => upgradeButton(action, i === screen.actions.length - 1 ? "primary" : "secondary"));
    // With no backend in the build, one note in the buttons' place, not one each.
    const actions = upgrade && !upgrade.open ? buttons.slice(0, 1) : buttons;
    // The plans to choose between, each with its price, a full-width row each.
    const plans = buttons.length === actions.length && screen.actions.some((action) => action.plan);
    return panel(screen.tone, screen.title, screen.until, panelText(screen.text), ...(actions.length ? [h("div", { className: plans ? "account-actions plans" : "account-actions" }, ...actions)] : []));
  }

  /**
   * A Subscribe, Upgrade, Resubscribe, Fix payment or Manage button, which all lead to the main
   * process's UpgradeService: Stripe's page, opened in the browser. In a build with no backend,
   * what it says in its place ("Subscriptions open soon").
   */
  function upgradeButton(action: PlanAction, kind: "primary" | "secondary" | "link"): HTMLElement {
    if (upgrade && !upgrade.open) return h("span", { className: "status-soon", textContent: upgrade.message ?? "Subscriptions open soon" });
    const b = button(kind, action.label, () => {
      if (!upgrade?.open) return;
      b.disabled = true;
      upgradeSaid = null;
      api.startUpgrade(action.kind, action.plan).then(
        (next) => {
          upgrade = next;
          upgradeSaid = next.message;
          render();
        },
        (err) => {
          upgradeSaid = cleanError(err);
          render();
        },
      );
    });
    if (action.detail) {
      b.title = action.detail;
      b.setAttribute("aria-label", `${action.label}: ${action.detail}`);
    }
    // Until the main process says the buttons can do anything (a moment, at the card's first showing).
    b.disabled = !upgrade?.open;
    return b;
  }

  /** Asks the main process for this computer among the account's, registering it with the backend if it isn't yet. */
  function askDevices(): void {
    const ask = ++devicesAsk;
    devicesAskedAt = Date.now();
    void api.getDevices().then((next) => {
      if (ask !== devicesAsk) return;
      showDevices(next);
    });
  }

  function showDevices(next: DevicesView): void {
    devicesAsk++;
    devices = next;
    // What happened is said for a while, then the card goes back to how it stands.
    if (next.notice) {
      setTimeout(() => {
        if (devices !== next) return;
        devices = { ...next, notice: null };
        if (view?.email) render();
      }, 10_000);
    }
    if (next.state !== "active") managing = false;
    if (confirming && !next.devices.some((device) => device.installationId === confirming)) confirming = null;
    if (view?.email) render();
  }

  const platformName = (platform: string) => (platform === "darwin" ? "macOS" : platform === "win32" ? "Windows" : platform === "linux" ? "Linux" : "A computer");
  const nameOf = (row: DeviceRow) => row.label || platformName(row.platform);
  const shortDate = (iso: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : null);
  const planName = () => (plan?.role === "owner" ? "account" : plan?.plan === "pro" ? "Pro plan" : plan?.plan === "starter" ? "Starter plan" : "plan");
  const computers = (n: number) => `${n} computer${n === 1 ? "" : "s"}`;

  /** The line under the plan's: this computer among the account's, and Manage, which opens them. */
  function devicesLine(): HTMLElement | null {
    if (devices?.state !== "active") return devices?.problem ? h("p", { className: "account-line offline", textContent: devices.problem }) : null;
    const limits = devices.limits;
    const manage = button("link", managing ? "Done" : "Manage", () => {
      managing = !managing;
      confirming = null;
      render();
    });
    manage.setAttribute("aria-expanded", String(managing));
    const count = !limits ? "This computer is on your account" : limits.maxDevices === null ? `This computer · ${computers(limits.used)}` : `This computer · ${limits.used} of ${computers(limits.maxDevices)}`;
    return h("p", { className: "account-devices" }, h("span", { textContent: count }), manage);
  }

  /** The account's computers, each but this one with Remove, and what removing one costs. */
  function deviceList(): HTMLElement[] {
    if (!devices) return [];
    const rows = devices.devices.map((row) => {
      const detail = row.status === "PENDING" ? "waiting for its code" : row.current ? "this computer" : (shortDate(row.lastSeenAt) ? `last used ${shortDate(row.lastSeenAt)}` : "in use");
      const item = h(
        "li",
        { className: "device" },
        h("span", { className: "device-text" }, h("span", { className: "device-name", textContent: nameOf(row), title: nameOf(row) }), h("span", { className: "device-detail", textContent: `${platformName(row.platform)} · ${detail}` })),
        ...(row.current || confirming === row.installationId ? [] : [button("link danger", "Remove", () => { confirming = row.installationId; render(); })]),
      );
      if (row.current) item.classList.add("current");
      return confirming === row.installationId ? [item, removal(row)] : [item];
    });
    const limits = devices.limits;
    const swaps = !limits ? null : limits.swapsLeft === null || limits.swapsPer30Days === null
      ? "Your account has no limit on computers, removals or people."
      : limits.swapsLeft > 0
        ? `${limits.swapsLeft} of ${limits.swapsPer30Days} removals left in the last 30 days.`
        : `No removals left in the last 30 days${shortDate(limits.nextSwapAt) ? `: the next is free on ${shortDate(limits.nextSwapAt)}` : ""}.`;
    return [h("ul", { className: "devices" }, ...rows.flat()), ...(swaps ? [h("p", { className: "account-line", textContent: swaps })] : [])];
  }

  /** Asks before `row` is removed, saying what it does: signed out at once, back only with a new code, and one of the plan's removals. */
  function removal(row: DeviceRow): HTMLElement {
    const name = nameOf(row);
    const limits = devices?.limits;
    const left = limits && limits.swapsPer30Days !== null && limits.swapsLeft !== null ? `Your ${planName()} allows ${limits.swapsPer30Days} removal${limits.swapsPer30Days === 1 ? "" : "s"} every 30 days, and you have ${limits.swapsLeft} left.` : "";
    const message = row.status === "PENDING"
      ? `Remove ${name}? It's waiting for its code, so removing it doesn't count against your removals.`
      : `Remove ${name}? It's signed out of OneProfile at once, and can come back only with a new code we email you. ${left}`;
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const back = button("secondary", "Cancel", () => { confirming = null; render(); });
    const go = h("button", { className: "secondary danger", type: "button", textContent: "Remove" });
    go.addEventListener("click", () => {
      go.disabled = true;
      back.disabled = true;
      api.removeDevice(row.installationId).then(
        (next) => {
          confirming = null;
          showDevices(next);
        },
        (err) => {
          go.disabled = false;
          back.disabled = false;
          problem.hidden = false;
          problem.textContent = cleanError(err);
        },
      );
    });
    return h("li", { className: "device-confirm", role: "group", ariaLabel: `Remove ${name}` }, h("p", { textContent: message.trim() }), problem, h("div", { className: "account-actions" }, back, go));
  }

  /**
   * The code that adds this computer couldn't be emailed: why, in words, and Try again, which asks
   * for it again at once (a code never sent holds nothing back). Its field shows once one is sent.
   */
  function codeNotSentPanel(): HTMLElement {
    const problem = h("div", { className: "form-error", role: "alert", textContent: devices?.problem ?? "We couldn't email your code. Try again in a few minutes." });
    const retry = h("button", { className: "primary", type: "button", textContent: "Try again" });
    retry.addEventListener("click", () => {
      retry.disabled = true;
      retry.textContent = "Sending…";
      api.resendDeviceCode().then(showDevices, (err) => {
        retry.disabled = false;
        retry.textContent = "Try again";
        problem.textContent = cleanError(err);
      });
    });
    return h(
      "div",
      { className: "account-form" },
      h("p", { className: "account-subhead", textContent: "Add this computer" }),
      note("To add this computer to your account, we email a code to your account's address. This time it couldn't be sent, so there's no code to enter yet."),
      problem,
      h("div", { className: "account-actions" }, retry),
    );
  }

  /** The emailed code that adds this computer to the account, with Send a new code. */
  function deviceCodeForm(): HTMLElement {
    const input = codeInput();
    const submit = h("button", { className: "primary", type: "submit", textContent: "Add this computer" });
    const problem = h("div", { className: "form-error", role: "alert", hidden: !devices?.problem, textContent: devices?.problem ?? "" });
    const say = (text: string | null) => {
      problem.hidden = !text;
      problem.textContent = text ?? "";
    };
    const resend = button("link", "Send a new code", () => {
      resend.disabled = true;
      api.resendDeviceCode().then(showDevices, (err) => {
        resend.disabled = false;
        say(cleanError(err));
      });
    });
    const to = devices?.sentTo ? `We emailed a code to ${devices.sentTo}` : "We email a code to your account's address";
    const el = h(
      "form",
      { className: "account-form", noValidate: true },
      h("p", { className: "account-subhead", textContent: "Add this computer" }),
      note(`${to} to add this computer to your account. Enter it to use OneProfile here.`),
      field("Code", input),
      h("p", { className: "account-resend" }, resend),
      problem,
      h("div", { className: "account-actions" }, submit),
    );
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      body.querySelector(".account-notice")?.remove();
      const code = input.value.trim();
      if (!/^\d{6}$/.test(code)) return say("Enter the 6-digit code from the email.");
      say(null);
      submit.disabled = true;
      submit.textContent = "Adding…";
      api.verifyDevice(code).then(showDevices, (err) => {
        submit.disabled = false;
        submit.textContent = "Add this computer";
        say(cleanError(err));
        input.select();
      });
    });
    return el;
  }

  /**
   * Unusual use set the account aside for review: this computer is verified again with a code
   * emailed to the account, which Email me a code asks for (the code's form then shows).
   */
  function reviewPanel(): HTMLElement {
    const problem = h("div", { className: "form-error", role: "alert", hidden: !devices?.problem, textContent: devices?.problem ?? "" });
    const send = h("button", { className: "primary", type: "button", textContent: "Email me a code" });
    send.addEventListener("click", () => {
      send.disabled = true;
      api.resendDeviceCode().then(showDevices, (err) => {
        send.disabled = false;
        problem.hidden = false;
        problem.textContent = cleanError(err);
      });
    });
    return panel("warn", "Verify this computer again", null, panelText("We noticed unusual use of your account. To keep it safe, this computer needs a code we email you before it's used again."), problem, h("div", { className: "account-actions" }, send));
  }

  /** What this computer needs of the card, for a signed-in account: its code, or a computer removed for it; or the line and, managing, the list. */
  function deviceParts(): HTMLElement[] {
    if (!devices) return [];
    if (devices.state === "code") return [devices.codeNotSent ? codeNotSentPanel() : deviceCodeForm()];
    if (devices.state === "review") return [reviewPanel()];
    if (devices.state === "limit") {
      const max = devices.limits?.maxDevices;
      const words = max === undefined || max === null ? "All the computers your plan allows are in use." : `Your ${planName()} allows ${computers(max)}, and ${max === 1 ? "it's" : "they're"} in use.`;
      // Starter's 1 computer: Pro has 2.
      const more = plan?.plan === "starter" ? [h("div", { className: "account-actions" }, upgradeButton({ kind: "upgrade", label: "Upgrade to Pro", plan: "pro" }, "primary"))] : [];
      return [panel("warn", "Computer limit reached", null, panelText(`${words} To use OneProfile on this one, remove ${max === 1 ? "it" : "one of them"} below.${more.length ? " Or upgrade to Pro for 2 computers." : ""}`), ...more), ...deviceList()];
    }
    const line = devicesLine();
    return [...(line ? [line] : []), ...(managing ? deviceList() : [])];
  }

  const sessionElsewhere = () => session?.state === "elsewhere" || session?.state === "taken-over";

  /** The session on another computer, its screen closed: which, and Use it here instead, which opens the screen again. */
  function sessionLine(): HTMLElement | null {
    if (!sessionElsewhere() || session?.screen) return null;
    const words = session?.state === "taken-over" ? `Moved to ${computerName(session)}` : `In use on ${computerName(session!)}`;
    return h("p", { className: "account-session" }, h("span", { textContent: words, title: words }), button("link", "Use it here instead", () => void api.showSession()));
  }

  /** Whether the profile the last run was for is on the plan: a line, in the warning colour where it isn't. */
  function claimLine(): HTMLElement | null {
    if (!claim) return null;
    const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
    const text = claim.included
      ? claim.max === null
        ? `${claim.profile}: ${people(claim.used)} on your account`
        : `${claim.profile}: ${claim.used} of ${claim.max} ${claim.max === 1 ? "person" : "people"} on your plan`
      : claim.max === 1
        ? `${claim.profile} isn't covered: your plan's 1 person is another profile`
        : `${claim.profile} isn't covered: your plan's ${claim.max} people are other profiles`;
    return h("p", { className: `account-plan${claim.included ? "" : " refused"}`, textContent: text });
  }

  /** The backend's line under a signed-in account: whether it answers, and for a test build, which it is. */
  function statusLine(): HTMLElement {
    const line = h("p", { className: "account-line" });
    const environment = status?.environment && status.environment !== "prod" ? ` · ${status.environment}${status.version ? ` ${status.version}` : ""}` : "";
    if (!status) line.textContent = "Checking the connection…";
    else if (status.state === "online") line.textContent = `Connected${environment}`;
    else if (status.state === "offline") {
      line.textContent = "Offline: OneProfile's server can't be reached";
      line.classList.add("offline");
    } else if (status.state === "mismatch") {
      line.textContent = `The server answers as another environment${environment}`;
      line.classList.add("offline");
    } else line.hidden = true;
    return line;
  }

  function renderPill(): void {
    if (!view) return;
    const screen = view.email && view.terms !== "required" ? accountStatus() : null;
    const [text, kind] = view.email
      ? view.terms === "required"
        ? ["Terms to accept", "needs-user"]
        : sessionElsewhere()
          ? ["In use elsewhere", "needs-user"]
        : devices?.state === "code"
          ? [devices.codeNotSent ? "Code not sent" : "Code needed", "needs-user"]
          : devices?.state === "limit"
            ? ["Computer limit", "needs-user"]
            : devices?.state === "review"
              ? ["Verify again", "needs-user"]
              : screen
                ? [screen.pill, PILL[screen.tone]]
                : ["Signed in", "submitted"]
      : view.step?.kind === "confirm-sign-up"
        ? ["Confirm email", "needs-user"]
        : view.step
          ? [view.step.kind === "reset-password" ? "New password" : "Signing in", "running"]
          : ["Not signed in", ""];
    pill.textContent = text;
    pill.className = `pill ${kind}`;
  }

  function render(): void {
    if (!view) return;
    card.hidden = !view.available;
    renderPill();
    const signedIn = !!view.email;
    signOut.hidden = !signedIn;
    const notice = view.notice ? [h("p", { className: "account-notice", role: "status", textContent: view.notice })] : [];
    // Open for what the account or this computer needs: a plan to act on, its code, a computer to remove; and while managing them.
    const needsDevice = signedIn && (devices?.state === "code" || devices?.state === "limit" || devices?.state === "review" || managing);
    const screen = signedIn && view.terms !== "required" ? accountStatus() : null;
    const needsPlan = !!screen && !screen.line && screen.kind !== "trial";
    const folded = signedIn && view.terms !== "required" && !needsDevice && !needsPlan;
    card.classList.toggle("folded", folded);
    if (signedIn) {
      // Asked again for each account, and once its terms are accepted, which starts a new account's trial.
      const asking = `${view.email}|${view.terms}`;
      if (planFor !== asking) {
        if (planFor?.split("|")[0] !== view.email) {
          plan = null;
          onPlan(null);
        }
        planFor = asking;
        if (view.terms !== "required") askPlan();
        if (!upgrade) void api.getUpgrade().then((next) => {
          upgrade = next;
          if (view?.email) render();
        });
      }
      // This computer is registered once the terms are accepted (every device route needs them), for each account.
      if (view.terms === "accepted" && devicesFor !== view.email) {
        devicesFor = view.email;
        devices = null;
        claim = null;
        askDevices();
      }
      const claimed = claimLine();
      const elsewhere = view.terms === "accepted" ? sessionLine() : null;
      body.replaceChildren(
        h("p", { className: "account-email", textContent: view.email ?? "", title: view.email ?? "" }),
        ...(screen ? [statusElement(screen)] : []),
        ...(upgradeSaid ? [h("p", { className: "account-line", role: "status", textContent: upgradeSaid })] : []),
        ...(view.terms === "accepted" ? deviceParts() : []),
        ...(elsewhere ? [elsewhere] : []),
        ...(claimed ? [claimed] : []),
        statusLine(),
        ...(view.terms === "accepted" && devices?.notice ? [h("p", { className: "account-notice", role: "status", textContent: devices.notice })] : []),
        ...(view.terms === "accepted" && sessionNotice ? [h("p", { className: "account-notice", role: "status", textContent: sessionNotice })] : []),
        ...notice,
        ...(view.terms === "required" ? [termsForm()] : []),
      );
      if (statusFor !== view.email) {
        statusFor = view.email;
        status = null;
        void api.backendStatus().then((next) => {
          status = next;
          if (view?.email) render();
        });
      }
      return;
    }
    statusFor = null;
    planFor = null;
    if (plan) onPlan(null);
    plan = null;
    upgradeSaid = null;
    devicesFor = null;
    devices = null;
    managing = false;
    confirming = null;
    claim = null;
    const step = stepFormFor(view);
    if (step) {
      body.replaceChildren(...notice, step);
    } else if (form === "sign-in") {
      body.replaceChildren(...notice, signInForm());
    } else if (form === "sign-up") {
      body.replaceChildren(signUpForm());
    } else if (form === "forgot") {
      body.replaceChildren(forgotForm());
    } else {
      body.replaceChildren(
        ...notice,
        note("Sign in or create your OneProfile account."),
        h(
          "div",
          { className: "account-actions" },
          button("secondary", "Create account", () => {
            form = "sign-up";
            render();
            focusFirst();
          }),
          button("primary", "Sign in", () => {
            form = "sign-in";
            render();
            focusFirst();
          }),
        ),
      );
    }
  }

  /** The first field still empty, where the user goes on typing. */
  function focusFirst(): void {
    const empty = [...body.querySelectorAll<HTMLInputElement>("input:not([type=checkbox])")].find((input) => !input.value);
    (empty ?? body.querySelector<HTMLInputElement>("input"))?.focus();
  }

  function show(next: AuthView): void {
    const changedStep = next.step?.kind !== view?.step?.kind || !!next.email !== !!view?.email;
    // A step under way, or a sign-in, replaces the form the card had open.
    if (next.step || next.email) form = "none";
    view = next;
    if (next.lastEmail && !email) email = next.lastEmail;
    render();
    if (changedStep) focusFirst();
  }

  signOut.addEventListener("click", () => {
    signOut.disabled = true;
    void act(() => api.signOut(), () => (form = "none")).finally(() => (signOut.disabled = false));
  });
  api.onAuth(show);
  // The plan as the backend said it after a request was refused (403 account_expired, say).
  api.onPlan((next) => showPlan(next));
  api.onDevices((next) => {
    // Another account's, or none: signed out, the card is shown anew from the account's view.
    if (view?.email && devicesFor === view.email) showDevices(next);
  });
  // Asked again as the window comes back, at most every 5 minutes (or at once after a failed ask):
  // a computer removed from the account meanwhile is signed out then, not at the next restart.
  // Back from Stripe's page (a billing button said to wait for the plan here): asked at once.
  window.addEventListener("focus", () => {
    if (view?.email && view.terms !== "required" && (upgradeSaid || Date.now() - planAskedAt > 5 * 60_000)) askPlan();
    if (!view?.email || view.terms !== "accepted" || devicesFor !== view.email) return;
    if (devices?.state === "code" || devices?.state === "limit") return;
    if (devices?.state === "unknown" || Date.now() - devicesAskedAt > 5 * 60_000) askDevices();
  });
  // The session's changes: the line while it is elsewhere, and once it is back here, a notice for a while.
  const showSession = (next: SessionView) => {
    if (next.notice && next.notice !== session?.notice) {
      const said = next.notice;
      sessionNotice = said;
      setTimeout(() => {
        if (sessionNotice !== said) return;
        sessionNotice = null;
        if (view?.email) render();
      }, 10_000);
    }
    if (next.state !== "held") sessionNotice = null;
    session = next;
    if (view?.email) render();
  };
  api.onSession(showSession);
  void api.getSession().then(showSession, () => undefined);
  api.onProfileClaim((next) => {
    claim = next;
    if (view?.email) render();
  });
  // The time left (the trial's, the payment's grace) counted down; once it is up, or every 15
  // minutes, the backend is asked again what the account is now.
  setInterval(() => {
    if (!view?.email || view.terms === "required") return;
    const now = Date.now();
    for (const left of body.querySelectorAll<HTMLElement>("[data-until]")) left.textContent = countdown(Number(left.dataset.until), now);
    const end = plan?.state === "TRIAL" ? plan.trialEndsAt : plan?.state === "PAST_DUE" && plan.graceEndsAt ? Date.parse(plan.graceEndsAt) : plan?.state === "CANCELLED" && plan.periodEnd ? Date.parse(plan.periodEnd) : null;
    if (end !== null && end <= now && endAsked !== end) {
      endAsked = end;
      askPlan();
    } else if (now - planAskedAt > 15 * 60_000) askPlan();
  }, 1000);
  const refresh = async () => {
    try {
      show(await api.getAuth());
    } catch (err) {
      card.hidden = false;
      body.replaceChildren(h("div", { className: "form-error", role: "alert", textContent: cleanError(err) }));
    }
  };
  void refresh();
  return { refresh };
}
