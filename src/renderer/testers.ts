import { lastDay } from "../shared/plan";
import type { Api, LimitSettings, PlanView, TesterRow, TestersView } from "../shared/types";
import type { AdminPanel } from "./admin";
import { limitFields, limitsEditor, limitsRow, PLAN_DEFAULT } from "./limits";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/**
 * The owner's testers, the Admin view's Testers panel (docs/api-contract.md, the /admin/testers
 * routes): asked for only while the backend says the signed-in account is the owner's (`show`, from
 * the Account card's plan), and again each time the panel opens. An email, an optional last day and
 * how many profiles and computers (docs/profile-limits.md; Plan default: a tester's own) invite one
 * (free Pro until then, or until cancelled): a new account's temporary password shows
 * once, with Copy, for the owner to hand on, as OneProfile emails nothing; it goes with Done or the
 * owner's next step, and is never kept. The testers are listed, those with access first, each with
 * its profiles and computers, Limits, and End access, which asks first. The backend decides each
 * action: this panel only says what it answered.
 */
export function initTesters(api: Api, h: H, panel: HTMLElement, cleanError: (err: unknown) => string, changed: () => void = () => undefined): { show(plan: PlanView | null): void; panel: AdminPanel } {
  const summary = panel.querySelector<HTMLElement>("#testers-summary")!;
  const body = panel.querySelector<HTMLElement>("#testers-body")!;
  /** The invite form's place, and the list's under it. */
  const form = h("div", { className: "invite" });
  const rest = h("div", { className: "testers-rest" });
  body.replaceChildren(form, rest);
  let owner = false;
  let view: TestersView | null = null;
  /** The tester whose cancelling is being confirmed. */
  let confirming: string | null = null;
  /** The tester whose limits are being changed under its row, and what is chosen. */
  let editing: { userId: string; draft: LimitSettings } | null = null;
  /** What the owner typed or chose that isn't secret, kept across a re-render. */
  let email = "";
  let until = "";
  let limits: LimitSettings = { ...PLAN_DEFAULT };
  /** The invite's two menus, told the defaults once the list says them. */
  let inviteLimits: ReturnType<typeof limitFields> | null = null;
  let ask = 0;
  /** A list asked for and not answered yet, for the Try again of a list that couldn't be had. */
  let loading = false;

  const button = (className: string, text: string, onClick: () => void) => {
    const b = h("button", { className, type: "button", textContent: text });
    b.addEventListener("click", onClick);
    return b;
  };
  const shortDate = (iso: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
  const active = () => view?.testers.filter((tester) => tester.state === "ACTIVE").length ?? 0;

  /**
   * A row's Limits opened: its editor shown at once, focused, and the accounts listed again so what
   * it says of the account's people and computers is now's; the editor stays focused across that.
   */
  function limitsOpened(): void {
    const focus = () => rest.querySelector<HTMLSelectElement>(".row-ask select")?.focus();
    load(focus);
    focus();
  }

  function load(then: () => void = () => undefined): void {
    const mine = ++ask;
    loading = true;
    render();
    void api.getTesters().then((next) => {
      if (mine !== ask || !owner) return;
      loading = false;
      view = next;
      render();
      then();
    });
  }

  /** The panel's line: who has access now, and how many no longer do. */
  function summaryText(): string {
    if (!view || view.state === "unknown") return "";
    if (!view.testers.length) return view.state === "offline" ? "" : "None yet";
    const over = view.testers.length - active();
    return [`${active()} with access`, ...(over ? [`${over} ended`] : [])].join(" · ");
  }

  /** A tester's state, as its pill says it. */
  function status(row: TesterRow): [string, string] {
    if (row.state === "CANCELLED") return ["Cancelled", ""];
    if (row.state === "ENDED") return ["Ended", ""];
    // Invited: not signed in yet, the temporary password still to use.
    return row.signedIn ? ["Pro", "submitted"] : ["Invited", "running"];
  }

  /** What a tester's line says of their access under their email. */
  function detail(row: TesterRow): string {
    if (row.state === "CANCELLED") return `Access cancelled ${shortDate(row.cancelledAt)}`.trim();
    if (row.state === "ENDED") return `Access ended ${row.endsAt ? lastDay(row.endsAt) : ""}`.trim();
    const ends = row.endsAt ? `Free Pro through ${lastDay(row.endsAt)}` : "Free Pro, no end date";
    return row.signedIn ? ends : `${ends} · hasn't signed in yet`;
  }

  function inviteForm(): HTMLElement {
    const input = h("input", { name: "tester-email", type: "email", value: email, autocomplete: "off", spellcheck: false, required: true, placeholder: "tester@example.com" });
    const today = new Date();
    const date = h("input", { name: "tester-until", type: "date", value: until, min: `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}` });
    const submit = h("button", { className: "primary", type: "submit", textContent: "Invite tester" });
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const fields = limitFields(h, "tester", limits, view?.defaults ?? null, (next) => (limits = next));
    inviteLimits = fields;
    const el = h(
      "form",
      { className: "invite-form", noValidate: true, ariaLabel: "Invite a tester" },
      h("label", { className: "field invite-email" }, h("span", { textContent: "Email" }), input),
      h("label", { className: "field invite-until" }, h("span", { textContent: "Last day (optional)" }), date),
      h("div", { className: "invite-submit" }, submit),
      h("div", { className: "invite-limits" }, fields.el),
      h("p", { className: "field-hint invite-hint", textContent: "Free Pro access through the last day. Leave it empty for no end date. Profiles is how many people they can add, on all their computers." }),
      problem,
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
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        say("Enter the tester's email address.");
        input.focus();
        return;
      }
      // Through the day picked: access ends as the next one starts, on this computer's calendar.
      const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(until);
      const endsAt = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]) + 1).toISOString() : null;
      if (until && (!endsAt || Date.parse(endsAt) <= Date.now())) {
        say("Pick a last day from today on, or leave it empty for no end date.");
        date.focus();
        return;
      }
      say(null);
      submit.disabled = true;
      submit.textContent = "Inviting…";
      api.inviteTester(email, endsAt, fields.value()).then(
        (next) => {
          email = "";
          until = "";
          limits = { ...PLAN_DEFAULT };
          // The invite sent: its form is made again, empty.
          form.replaceChildren();
          shown(next);
          form.querySelector<HTMLInputElement>("[name=tester-email]")?.focus();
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

  /**
   * A new tester's temporary password, this once: to copy and hand on. Done forgets it, here and in
   * the main process; so does any other step the owner takes.
   */
  function issuedPassword(issued: NonNullable<TestersView["issued"]>): HTMLElement {
    const copied = h("span", { className: "issued-copied", role: "status" });
    const copy = button("secondary", "Copy", () => {
      void api.copyTesterPassword().then(
        (done) => {
          copy.textContent = done ? "Copied" : "Copy";
          copied.textContent = done ? "" : "Couldn't copy it: select it and copy it yourself.";
        },
        () => (copied.textContent = "Couldn't copy it: select it and copy it yourself."),
      );
    });
    const done = button("primary", "Done", () => {
      done.disabled = true;
      void api.dismissTesterPassword().then(shown, () => (done.disabled = false));
    });
    const password = h("code", { className: "issued-password", textContent: issued.password, ariaLabel: `Temporary password for ${issued.email}` });
    return h(
      "section",
      { className: "issued", ariaLabel: "Temporary password" },
      h("p", { className: "issued-title", textContent: `Temporary password for ${issued.email}` }),
      h("div", { className: "issued-row" }, password, copy),
      h("p", { className: "issued-hint", textContent: "Shown this once and kept nowhere: send it to them yourself. It works for 3 days, and they choose their own password when they first sign in." }),
      copied,
      h("div", { className: "account-actions" }, done),
    );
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
      { className: "row-confirm", role: "group", ariaLabel: `End ${name}'s access` },
      h("p", { textContent: `End ${name}'s access? OneProfile stops working for them at their next request. You can invite them again later.` }),
      problem,
      h("div", { className: "account-actions" }, keep, go),
    );
  }

  /** A tester's limits changed under its row: the backend's answer, then the testers listed again. */
  function changingLimits(row: TesterRow & { limits: NonNullable<TesterRow["limits"]> }, draft: LimitSettings): HTMLElement {
    return limitsEditor(h, {
      name: row.email || "this tester",
      limits: row.limits,
      draft,
      save: async (next) => {
        await api.setLimits(row.userId, next);
        load();
      },
      close: () => {
        editing = null;
        render();
      },
      cleanError,
    });
  }

  /** A group of testers under its heading: those with access, or those whose access is over. */
  function group(title: string, rows: TesterRow[]): HTMLElement[] {
    if (!rows.length) return [];
    const items = rows.flatMap((row) => {
      const name = row.email || "Account deleted";
      const [label, tone] = status(row);
      const asking = confirming === row.userId || editing?.userId === row.userId;
      const actions = row.state === "ACTIVE" && !asking
        ? [
            button("link danger", "End access", () => {
              editing = null;
              confirming = row.userId;
              render();
              rest.querySelector<HTMLButtonElement>(".row-confirm .secondary")?.focus();
            }),
          ]
        : [];
      const limiting = row.limits && !asking
        ? () => {
            confirming = null;
            editing = { userId: row.userId, draft: { ...row.limits!.set } };
            limitsOpened();
          }
        : null;
      const item = h(
        "li",
        { className: `tester${row.state === "ACTIVE" ? "" : " over"}` },
        h("span", { className: "tester-text" }, h("span", { className: "tester-email", textContent: name, title: name }), h("span", { className: "tester-detail", textContent: detail(row) })),
        h("span", { className: `pill ${tone}`, textContent: label }),
        h("span", { className: "tester-action" }, ...actions),
        ...(row.limits && row.state === "ACTIVE" ? [limitsRow(h, row.limits, limiting)] : []),
      );
      if (confirming === row.userId) return [item, cancelling(row)];
      if (editing?.userId === row.userId && row.limits) return [item, changingLimits({ ...row, limits: row.limits }, editing.draft)];
      return [item];
    });
    return [h("h3", { className: "admin-group" }, h("span", { textContent: title }), h("span", { className: "tab-count", textContent: String(rows.length) })), h("ul", { className: "testers" }, ...items)];
  }

  function list(): HTMLElement[] {
    if (!view || view.state === "unknown") return [h("p", { className: "admin-empty", role: "status", textContent: "Loading testers…" })];
    if (view.state === "offline" && !view.testers.length) {
      const retry = button("secondary", loading ? "Trying again…" : "Try again", () => load());
      retry.disabled = loading;
      return [h("div", { className: "admin-callout" }, h("p", { textContent: view.problem ?? "OneProfile's server couldn't be reached." }), retry)];
    }
    if (!view.testers.length) return [h("p", { className: "admin-empty", textContent: "No testers yet. Invite someone above to give them free Pro access." })];
    return [
      ...group("With access", view.testers.filter((row) => row.state === "ACTIVE")),
      ...group("Access ended", view.testers.filter((row) => row.state !== "ACTIVE")),
    ];
  }

  function render(): void {
    if (!owner) {
      form.replaceChildren();
      rest.replaceChildren();
      summary.textContent = "";
      changed();
      return;
    }
    summary.textContent = summaryText();
    // The form is made once a list is asked for, and again only once an invite is sent, so a
    // render while the owner types keeps what is typed and where the keyboard is.
    if (!form.childElementCount) form.append(inviteForm());
    inviteLimits?.known(view?.defaults ?? null);
    const offline = view?.state === "offline" && view.testers.length && view.problem ? [h("p", { className: "account-line offline", role: "status", textContent: view.problem })] : [];
    rest.replaceChildren(
      ...(view?.notice ? [h("p", { className: "account-notice", role: "status", textContent: view.notice })] : []),
      ...(view?.issued ? [issuedPassword(view.issued)] : []),
      ...offline,
      h("div", { className: "testers-list" }, ...list()),
    );
    changed();
  }

  function shown(next: TestersView): void {
    ask++;
    loading = false;
    view = next;
    render();
    // What happened is said for a while, long enough to read it, then the panel goes back to the
    // list; a temporary password shown stays until Done.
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
  // The owner routes need this computer added to the account: asked before it was, the list is
  // asked again once it is.
  api.onDevices((devices) => {
    if (owner && devices.state === "active" && view?.state !== "ready") load();
  });

  return {
    show(plan) {
      const now = plan?.role === "owner" && plan.allowed;
      if (now === owner) return;
      owner = now;
      view = null;
      confirming = null;
      editing = null;
      email = "";
      until = "";
      limits = { ...PLAN_DEFAULT };
      ask++;
      form.replaceChildren();
      if (owner) load();
      else render();
    },
    panel: {
      id: "testers",
      title: "Testers",
      el: panel,
      badge: () => (view?.state === "ready" || view?.testers.length ? String(active()) : ""),
      opened() {
        // Asked again, as testers sign in and grants end meanwhile.
        confirming = null;
        editing = null;
        if (owner) load();
        form.querySelector<HTMLInputElement>("[name=tester-email]")?.focus();
      },
      prefill(address) {
        // The invite made again with the address, its last day next to choose.
        email = address;
        form.replaceChildren();
        render();
        form.querySelector<HTMLInputElement>("[name=tester-until]")?.focus();
      },
    },
  };
}
