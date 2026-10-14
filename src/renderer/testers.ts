import { lastDay } from "../shared/plan";
import type { Api, PlanView, TesterRow, TestersView } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/**
 * The owner's Testers card (docs/api-contract.md, the /admin/testers routes): shown only while the
 * backend says the signed-in account is the owner's (`show`, from the Account card's plan), and
 * hidden otherwise. Folded, a line of how many testers have access, and Manage; opened, an email and
 * an optional last day to invite one (Cognito emails a temporary password; free Pro until then, or
 * until cancelled), and the testers, each that has access with End access, which asks first. The
 * backend decides each action: this card only says what it answered.
 */
export function initTesters(api: Api, h: H, card: HTMLElement, cleanError: (err: unknown) => string): { show(plan: PlanView | null): void } {
  const manage = card.querySelector<HTMLButtonElement>("#testers-manage")!;
  const summary = card.querySelector<HTMLElement>("#testers-summary")!;
  const body = card.querySelector<HTMLElement>("#testers-body")!;
  let owner = false;
  let view: TestersView | null = null;
  let managing = false;
  /** The tester whose cancelling is being confirmed. */
  let confirming: string | null = null;
  /** What the owner typed that isn't secret, kept across a re-render. */
  let email = "";
  let until = "";
  let ask = 0;

  const button = (className: string, text: string, onClick: () => void) => {
    const b = h("button", { className, type: "button", textContent: text });
    b.addEventListener("click", onClick);
    return b;
  };
  const shortDate = (iso: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
  const testers = (n: number) => `${n} tester${n === 1 ? "" : "s"}`;

  function load(): void {
    const mine = ++ask;
    void api.getTesters().then((next) => {
      if (mine !== ask || !owner) return;
      view = next;
      render();
    });
  }

  /** The folded line: who has access now, and how many no longer do. */
  function summaryText(): { text: string; offline: boolean } {
    if (!view || view.state === "unknown") return { text: "Checking…", offline: false };
    if (view.state === "offline" && !view.testers.length) return { text: view.problem ?? "OneProfile's server couldn't be reached.", offline: true };
    const active = view.testers.filter((tester) => tester.state === "ACTIVE").length;
    const over = view.testers.length - active;
    if (!view.testers.length) return { text: "No testers yet", offline: false };
    return { text: `${active ? testers(active) : "No testers"} with access${over ? `, ${over} ended` : ""}`, offline: false };
  }

  /** What a tester's line says of them under their email. */
  function detail(row: TesterRow): string {
    if (row.state === "CANCELLED") return `Cancelled ${shortDate(row.cancelledAt)}`;
    if (row.state === "ENDED") return `Ended ${row.endsAt ? lastDay(row.endsAt) : ""}`.trim();
    const ends = row.endsAt ? `through ${lastDay(row.endsAt)}` : "no end date";
    // Invited: not signed in yet, the email's temporary password still to use.
    return `${row.signedIn ? "Pro" : "Invited"} · ${ends}`;
  }

  function inviteForm(): HTMLElement {
    const input = h("input", { name: "tester-email", type: "email", value: email, autocomplete: "off", spellcheck: false, required: true, placeholder: "tester@example.com" });
    const today = new Date();
    const date = h("input", { name: "tester-until", type: "date", value: until, min: `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}` });
    const submit = h("button", { className: "primary", type: "submit", textContent: "Invite tester" });
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const el = h(
      "form",
      { className: "account-form", noValidate: true },
      h("label", { className: "field wide" }, h("span", { textContent: "Email" }), input),
      h("label", { className: "field wide" }, h("span", { textContent: "Last day (optional)" }), date, h("span", { className: "field-hint", textContent: "Free Pro access through this day. Leave it empty for no end; you can end it at any time." })),
      problem,
      h("div", { className: "account-actions" }, submit),
    );
    input.addEventListener("input", () => (email = input.value));
    date.addEventListener("input", () => (until = date.value));
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      email = input.value.trim();
      until = date.value;
      const say = (text: string | null) => {
        problem.hidden = !text;
        problem.textContent = text ?? "";
      };
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return say("Enter the tester's email address.");
      // Through the day picked: access ends as the next one starts, on this computer's calendar.
      const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(until);
      const endsAt = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]) + 1).toISOString() : null;
      if (until && (!endsAt || Date.parse(endsAt) <= Date.now())) return say("Pick a last day from today on, or leave it empty for no end.");
      say(null);
      submit.disabled = true;
      submit.textContent = "Inviting…";
      api.inviteTester(email, endsAt).then(
        (next) => {
          email = "";
          until = "";
          shown(next);
        },
        (err) => {
          submit.disabled = false;
          submit.textContent = "Invite tester";
          say(cleanError(err));
        },
      );
    });
    return el;
  }

  /** Asks before `row`'s access is cancelled, saying what it does. */
  function cancelling(row: TesterRow): HTMLElement {
    const name = row.email || "this tester";
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const keep = button("secondary", "Keep", () => {
      confirming = null;
      render();
    });
    const go = h("button", { className: "secondary danger", type: "button", textContent: "End access" });
    go.addEventListener("click", () => {
      go.disabled = true;
      keep.disabled = true;
      api.cancelTester(row.userId).then(
        (next) => {
          confirming = null;
          shown(next);
        },
        (err) => {
          go.disabled = false;
          keep.disabled = false;
          problem.hidden = false;
          problem.textContent = cleanError(err);
        },
      );
    });
    return h(
      "li",
      { className: "device-confirm", role: "group", ariaLabel: `End ${name}'s access` },
      h("p", { textContent: `End ${name}'s access? OneProfile stops working for them at their next request. You can invite them again later.` }),
      problem,
      h("div", { className: "account-actions" }, keep, go),
    );
  }

  function list(): HTMLElement | null {
    if (!view?.testers.length) return null;
    const rows = view.testers.flatMap((row) => {
      const name = row.email || "Account deleted";
      const item = h(
        "li",
        { className: `device tester${row.state === "ACTIVE" ? "" : " over"}` },
        h("span", { className: "device-text" }, h("span", { className: "device-name", textContent: name, title: name }), h("span", { className: "device-detail", textContent: detail(row) })),
        ...(row.state === "ACTIVE" && confirming !== row.userId
          ? [
              button("link danger", "End access", () => {
                confirming = row.userId;
                render();
              }),
            ]
          : []),
      );
      return confirming === row.userId ? [item, cancelling(row)] : [item];
    });
    return h("ul", { className: "devices testers" }, ...rows);
  }

  function render(): void {
    card.hidden = !owner;
    if (!owner) return;
    const line = summaryText();
    summary.textContent = line.text;
    summary.classList.toggle("offline", line.offline);
    card.classList.toggle("folded", !managing);
    body.hidden = !managing;
    manage.textContent = managing ? "Done" : "Manage";
    manage.setAttribute("aria-expanded", String(managing));
    if (!managing) return;
    const listed = list();
    body.replaceChildren(
      ...(view?.notice ? [h("p", { className: "account-notice", role: "status", textContent: view.notice })] : []),
      ...(view?.state === "offline" && view.problem ? [h("p", { className: "account-line offline", textContent: view.problem })] : []),
      inviteForm(),
      ...(listed ? [listed] : []),
    );
  }

  function shown(next: TestersView): void {
    ask++;
    view = next;
    render();
    // What happened is said for a while, long enough to read it (a test environment's address
    // approval says more), then the card goes back to the list.
    if (next.notice) {
      setTimeout(
        () => {
          if (view !== next) return;
          view = { ...next, notice: null };
          render();
        },
        Math.max(10_000, next.notice.length * 80),
      );
    }
  }

  api.onTesters((next) => {
    if (owner) shown(next);
  });
  // The owner routes need this computer added to the account: asked before its code was entered,
  // the list is asked again once it is.
  api.onDevices((devices) => {
    if (owner && devices.state === "active" && view?.state !== "ready") load();
  });
  manage.addEventListener("click", () => {
    managing = !managing;
    confirming = null;
    // Opened: the list asked again, as testers sign in and grants end meanwhile.
    if (managing) load();
    render();
    if (managing) body.querySelector<HTMLInputElement>("input")?.focus();
  });

  return {
    show(plan) {
      const now = plan?.role === "owner" && plan.allowed;
      if (now === owner) return;
      owner = now;
      view = null;
      managing = false;
      confirming = null;
      email = "";
      until = "";
      ask++;
      if (owner) load();
      render();
    },
  };
}
