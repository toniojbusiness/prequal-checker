import { PASSWORD_POLICY, passwordProblem } from "../shared/password";
import { planLine } from "../shared/plan";
import type { AccountDocument, Api, AuthView, BackendStatus, PlanView } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** The signed-out card's form, when it shows one: its own state, as a step of the main process's isn't under way. */
type Form = "none" | "sign-in" | "sign-up" | "forgot";

/**
 * The Account card: the OneProfile account (docs/aws-architecture.md, "Signing in"). Signed out,
 * Sign in and Create account, and their forms: the sign-up's with the password policy and the
 * required terms checkbox, whose documents open in the browser; then the steps Cognito asks for
 * (the emailed code, a new password, an authenticator code). Signed in, it folds to the account's
 * email, a line with its plan and state ("Pro trial - 23 h left"), and the backend's status line,
 * with Sign out. Nothing in the app waits on it yet. Passwords and codes go to the main process as
 * they are submitted, and are never kept here.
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
    const folded = signedIn && view.terms !== "required";
    card.classList.toggle("folded", folded);
    if (signedIn) {
      // Asked again for each account, and once its terms are accepted, which starts a new account's trial.
      const asking = `${view.email}|${view.terms}`;
      if (planFor !== asking) {
        if (planFor?.split("|")[0] !== view.email) plan = null;
        planFor = asking;
        if (view.terms !== "required") askPlan();
      }
      const line = planElement();
      body.replaceChildren(h("p", { className: "account-email", textContent: view.email ?? "", title: view.email ?? "" }), ...(line ? [line] : []), statusLine(), ...notice, ...(view.terms === "required" ? [termsForm()] : []));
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
