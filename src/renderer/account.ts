import { PASSWORD_POLICY, passwordProblem } from "../shared/password";
import { planLine } from "../shared/plan";
import type { AccountDocument, Api, AuthView, BackendStatus, DeviceRow, DevicesView, PlanView, ProfileClaimView } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** The signed-out card's form, when it shows one: its own state, as a step of the main process's isn't under way. */
type Form = "none" | "sign-in" | "sign-up" | "forgot";

/**
 * The Account card: the OneProfile account (docs/aws-architecture.md, "Signing in"). Signed out,
 * Sign in and Create account, and their forms: the sign-up's with the password policy and the
 * required terms checkbox, whose documents open in the browser; then the steps Cognito asks for
 * (the emailed code, a new password, an authenticator code). Signed in, it folds to the account's
 * email, a line with its plan and state ("Pro trial - 23 h left"), this computer among the account's
 * ("This computer · 1 of 2 computers", Manage), and the backend's status line, with Sign out. It
 * opens for what this computer needs: the code emailed to add it, or, with the plan's computers all
 * in use, the list to remove one from (removing asks first, saying what it does). Nothing in the app
 * waits on it yet. Passwords and codes go to the main process as they are submitted, and are never
 * kept here.
 */
export function initAccount(api: Api, h: H, card: HTMLElement, cleanError: (err: unknown) => string): { refresh(): Promise<void> } {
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
  /** The trial end the backend was asked about again, once it passed. */
  let endAsked: number | null = null;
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

  /** Asks the backend for the plan, for the card's line. */
  function askPlan(): void {
    const ask = ++planAsk;
    void api.getPlan().then((next) => {
      if (ask !== planAsk) return;
      plan = next;
      if (view?.email) render();
    });
  }

  /** The account's plan and state, in a line: null until the backend says, or while the terms are to accept. */
  function planElement(): HTMLElement | null {
    const line = plan && planLine(plan);
    return line ? h("p", { className: `account-plan${line.allowed ? "" : " refused"}`, textContent: line.text }) : null;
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
  const planName = () => (plan?.plan === "pro" ? "Pro plan" : plan?.plan === "starter" ? "Starter plan" : "plan");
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
    return h("p", { className: "account-devices" }, h("span", { textContent: limits ? `This computer · ${limits.used} of ${computers(limits.maxDevices)}` : "This computer is on your account" }), manage);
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
    const swaps = !limits ? null : limits.swapsLeft > 0
      ? `${limits.swapsLeft} of ${limits.swapsPer30Days} removals left in the last 30 days.`
      : `No removals left in the last 30 days${shortDate(limits.nextSwapAt) ? `: the next is free on ${shortDate(limits.nextSwapAt)}` : ""}.`;
    return [h("ul", { className: "devices" }, ...rows.flat()), ...(swaps ? [h("p", { className: "account-line", textContent: swaps })] : [])];
  }

  /** Asks before `row` is removed, saying what it does: signed out at once, back only with a new code, and one of the plan's removals. */
  function removal(row: DeviceRow): HTMLElement {
    const name = nameOf(row);
    const limits = devices?.limits;
    const left = limits ? `Your ${planName()} allows ${limits.swapsPer30Days} removal${limits.swapsPer30Days === 1 ? "" : "s"} every 30 days, and you have ${limits.swapsLeft} left.` : "";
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

  /** What this computer needs of the card, for a signed-in account: its code, or a computer removed for it; or the line and, managing, the list. */
  function deviceParts(): HTMLElement[] {
    if (!devices) return [];
    if (devices.state === "code") return [deviceCodeForm()];
    if (devices.state === "limit") {
      const max = devices.limits?.maxDevices;
      const words = max === undefined ? "All the computers your plan allows are in use." : `Your ${planName()} allows ${computers(max)}, and ${max === 1 ? "it's" : "they're"} in use.`;
      return [h("p", { className: "account-subhead", textContent: "Add this computer" }), note(`${words} To use OneProfile on this one, remove one of them.`), ...deviceList()];
    }
    const line = devicesLine();
    return [...(line ? [line] : []), ...(managing ? deviceList() : [])];
  }

  /** Whether the profile the last run was for is on the plan: a line, in the warning colour where it isn't. */
  function claimLine(): HTMLElement | null {
    if (!claim) return null;
    const text = claim.included
      ? `${claim.profile}: ${claim.used} of ${claim.max} ${claim.max === 1 ? "person" : "people"} on your plan`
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
    const [text, kind] = view.email
      ? view.terms === "required"
        ? ["Terms to accept", "needs-user"]
        : devices?.state === "code"
          ? ["Code needed", "needs-user"]
          : devices?.state === "limit"
            ? ["Computer limit", "needs-user"]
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
    // Open for what this computer needs: its code, or a computer to remove; and while managing them.
    const needsDevice = signedIn && (devices?.state === "code" || devices?.state === "limit" || managing);
    const folded = signedIn && view.terms !== "required" && !needsDevice;
    card.classList.toggle("folded", folded);
    if (signedIn) {
      // Asked again for each account, and once its terms are accepted, which starts a new account's trial.
      const asking = `${view.email}|${view.terms}`;
      if (planFor !== asking) {
        if (planFor?.split("|")[0] !== view.email) plan = null;
        planFor = asking;
        if (view.terms !== "required") askPlan();
      }
      // This computer is registered once the terms are accepted (every device route needs them), for each account.
      if (view.terms === "accepted" && devicesFor !== view.email) {
        devicesFor = view.email;
        devices = null;
        claim = null;
        askDevices();
      }
      const line = planElement();
      const claimed = claimLine();
      body.replaceChildren(
        h("p", { className: "account-email", textContent: view.email ?? "", title: view.email ?? "" }),
        ...(line ? [line] : []),
        ...(view.terms === "accepted" ? deviceParts() : []),
        ...(claimed ? [claimed] : []),
        statusLine(),
        ...(view.terms === "accepted" && devices?.notice ? [h("p", { className: "account-notice", role: "status", textContent: devices.notice })] : []),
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
    plan = null;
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
  api.onPlan((next) => {
    planAsk++;
    plan = next;
    if (view?.email) render();
  });
  api.onDevices((next) => {
    // Another account's, or none: signed out, the card is shown anew from the account's view.
    if (view?.email && devicesFor === view.email) showDevices(next);
  });
  // Asked again as the window comes back, at most every 5 minutes (or at once after a failed ask):
  // a computer removed from the account meanwhile is signed out then, not at the next restart.
  window.addEventListener("focus", () => {
    if (!view?.email || view.terms !== "accepted" || devicesFor !== view.email) return;
    if (devices?.state === "code" || devices?.state === "limit") return;
    if (devices?.state === "unknown" || Date.now() - devicesAskedAt > 5 * 60_000) askDevices();
  });
  api.onProfileClaim((next) => {
    claim = next;
    if (view?.email) render();
  });
  // The trial's time left, kept current; once it is up, the backend is asked again for what it is now.
  setInterval(() => {
    if (!view?.email || plan?.state !== "TRIAL") return;
    if (plan.trialEndsAt !== null && plan.trialEndsAt <= Date.now() && endAsked !== plan.trialEndsAt) {
      endAsked = plan.trialEndsAt;
      askPlan();
    }
    const line = planLine(plan);
    const shown = body.querySelector(".account-plan");
    if (line && shown) shown.textContent = line.text;
  }, 60_000);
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
