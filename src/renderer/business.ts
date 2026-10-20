import type { Api, BusinessPanelView, BusinessRow, LimitSettings, PlanView } from "../shared/types";
import type { AdminPanel } from "./admin";
import { limitFields, limitsEditor, limitsRow, PLAN_DEFAULT } from "./limits";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** A price as the owner types it ("499", "$1,250.50"), in US cents; null for anything that isn't a price of at least $1.00. */
export function centsOf(typed: string): number | null {
  const text = typed.trim().replace(/^\$\s*/, "").replace(/,(?=\d{3}(\D|$))/g, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(text)) return null;
  const [whole = "0", part = ""] = text.split(".");
  const cents = Number(whole) * 100 + Number(part.padEnd(2, "0"));
  return cents >= 100 ? cents : null;
}

/** `cents` in dollars, as the panel writes prices: "$1,250.00". */
export function dollarsOf(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * The owner's OneProfile Business accounts, the Admin view's Business panel (docs/api-contract.md,
 * the /admin/business routes): asked for only while the backend says the signed-in account is the
 * owner's (`show`, from the Account card's plan), and again each time the panel opens. An email, a
 * monthly price and an optional note invite one: a new account's temporary password shows once,
 * with Copy, for the owner to hand on, as OneProfile emails nothing; it goes with Done or the
 * owner's next step, and is never kept. How many profiles and computers it may have go with the
 * invite (docs/profile-limits.md; Plan default: Business's, any number). The accounts are listed,
 * those still open first, each with its profiles and computers, Limits, Change price (from its next
 * billing period) and End access (at its period's end, or now), each asked under its row. The
 * backend decides each action: this panel only says what it answered.
 */
export function initBusiness(api: Api, h: H, panel: HTMLElement, cleanError: (err: unknown) => string, changed: () => void = () => undefined): { show(plan: PlanView | null): void; panel: AdminPanel } {
  const summary = panel.querySelector<HTMLElement>("#business-summary")!;
  const body = panel.querySelector<HTMLElement>("#business-body")!;
  /** The invite form's place, and the list's under it. */
  const form = h("div", { className: "invite" });
  const rest = h("div", { className: "testers-rest" });
  body.replaceChildren(form, rest);
  let owner = false;
  let view: BusinessPanelView | null = null;
  /** The account whose price change, end or limits is being asked under its row, and which (with the limits chosen). */
  let asking: { userId: string; kind: "price" | "end" } | { userId: string; kind: "limits"; draft: LimitSettings } | null = null;
  /** What the owner typed or chose that isn't secret, kept across a re-render. */
  let email = "";
  let price = "";
  let note = "";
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
  const ahead = (iso: string | null) => !!iso && Date.parse(iso) > Date.now();
  /** Whether the owner may still change it: not ended by them. */
  const open = (row: BusinessRow) => !row.endedAt;
  const listed = () => view?.accounts.filter(open).length ?? 0;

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
    void api.getBusiness().then((next) => {
      if (mine !== ask || !owner) return;
      loading = false;
      view = next;
      render();
      then();
    });
  }

  /** The panel's line: how many are paying, how many invited, how many ended. */
  function summaryText(): string {
    if (!view || view.state === "unknown") return "";
    if (!view.accounts.length) return view.state === "offline" ? "" : "None yet";
    const paying = view.accounts.filter((row) => open(row) && (row.state === "ACTIVE" || row.state === "PAST_DUE")).length;
    const invited = view.accounts.filter((row) => open(row) && row.state === "INVITED").length;
    const over = view.accounts.length - listed();
    return [`${paying} active`, ...(invited ? [`${invited} invited`] : []), ...(over ? [`${over} ended`] : [])].join(" · ");
  }

  /** An account's state, as its pill says it. */
  function status(row: BusinessRow): [string, string] {
    if (row.state === "ACTIVE") return ["Active", "submitted"];
    if (row.state === "PAST_DUE") return ["Past due", "needs-user"];
    if (row.state === "CANCELLED") return ["Cancelled", ""];
    return ["Invited", "running"];
  }

  /** What an account's line says under its email: its price, and where it stands. */
  function detail(row: BusinessRow): string {
    const month = `${dollarsOf(row.priceCents)}/month`;
    if (row.endedAt) return ahead(row.endsAt) ? `${month} · access ends ${shortDate(row.endsAt)}` : `Access ended ${shortDate(row.endsAt ?? row.endedAt)}`;
    if (row.state === "ACTIVE") return `${month} · renews ${shortDate(row.periodEnd)}`.replace(/ · renews $/, "");
    if (row.state === "PAST_DUE") return `${month} · payment failed`;
    if (row.state === "CANCELLED") return `${month} · they cancelled, on until ${shortDate(row.periodEnd)}`.replace(/, on until $/, "");
    return row.signedIn ? `${month} · not subscribed yet` : `${month} · hasn't signed in yet`;
  }

  function inviteForm(): HTMLElement {
    const input = h("input", { name: "business-email", type: "email", value: email, autocomplete: "off", spellcheck: false, required: true, placeholder: "owner@business.example" });
    const amount = h("input", { name: "business-price", type: "text", inputMode: "decimal", value: price, autocomplete: "off", required: true, placeholder: "499.00" });
    const remark = h("input", { name: "business-note", type: "text", value: note, autocomplete: "off", maxLength: 200, placeholder: "Who they are, for you alone" });
    const submit = h("button", { className: "primary", type: "submit", textContent: "Invite to Business" });
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const fields = limitFields(h, "business", limits, view?.defaults ?? null, (next) => (limits = next));
    inviteLimits = fields;
    const el = h(
      "form",
      { className: "invite-form business-form", noValidate: true, ariaLabel: "Invite an account to OneProfile Business" },
      h("label", { className: "field invite-email" }, h("span", { textContent: "Email" }), input),
      h("label", { className: "field invite-price" }, h("span", { textContent: "Monthly price (USD)" }), h("span", { className: "price-input" }, h("span", { className: "price-sign", textContent: "$", ariaHidden: "true" }), amount)),
      h("div", { className: "invite-submit" }, submit),
      h("label", { className: "field invite-note" }, h("span", { textContent: "Note (optional)" }), remark),
      h("div", { className: "invite-limits" }, fields.el),
      h("p", { className: "field-hint invite-hint", textContent: "They see only OneProfile Business, at this price, and pay it monthly through Stripe. The note is yours alone." }),
      problem,
    );
    input.addEventListener("input", () => (email = input.value));
    amount.addEventListener("input", () => (price = amount.value));
    remark.addEventListener("input", () => (note = remark.value));
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      email = input.value.trim();
      price = amount.value.trim();
      note = remark.value.trim();
      const say = (text: string | null) => {
        problem.hidden = !text;
        problem.textContent = text ?? "";
      };
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        say("Enter the account's email address.");
        input.focus();
        return;
      }
      const cents = centsOf(price);
      if (cents === null) {
        say("Enter a monthly price of at least $1.00, such as 499 or 499.50.");
        amount.focus();
        return;
      }
      say(null);
      submit.disabled = true;
      submit.textContent = "Inviting…";
      api.inviteBusiness(email, cents, note, fields.value()).then(
        (next) => {
          email = "";
          price = "";
          note = "";
          limits = { ...PLAN_DEFAULT };
          // The invite sent: its form is made again, empty.
          form.replaceChildren();
          shown(next);
          form.querySelector<HTMLInputElement>("[name=business-email]")?.focus();
        },
        (err) => {
          submit.disabled = false;
          submit.textContent = "Invite to Business";
          say(cleanError(err));
        },
      );
    });
    return el;
  }

  /** A new account's temporary password, this once: to copy and hand on. Done forgets it, here and in the main process. */
  function issuedPassword(issued: NonNullable<BusinessPanelView["issued"]>): HTMLElement {
    const copied = h("span", { className: "issued-copied", role: "status" });
    const copy = button("secondary", "Copy", () => {
      void api.copyBusinessPassword().then(
        (done) => {
          copy.textContent = done ? "Copied" : "Copy";
          copied.textContent = done ? "" : "Couldn't copy it: select it and copy it yourself.";
        },
        () => (copied.textContent = "Couldn't copy it: select it and copy it yourself."),
      );
    });
    const done = button("primary", "Done", () => {
      done.disabled = true;
      void api.dismissBusinessPassword().then(shown, () => (done.disabled = false));
    });
    const password = h("code", { className: "issued-password", textContent: issued.password, ariaLabel: `Temporary password for ${issued.email}` });
    return h(
      "section",
      { className: "issued", ariaLabel: "Temporary password" },
      h("p", { className: "issued-title", textContent: `Temporary password for ${issued.email}` }),
      h("div", { className: "issued-row" }, password, copy),
      h("p", { className: "issued-hint", textContent: "Shown this once and kept nowhere: send it to them yourself. It works for 3 days, and they choose their own password when they first sign in. Then they subscribe to Business from the app." }),
      copied,
      h("div", { className: "account-actions" }, done),
    );
  }

  /** The new price for `row`, asked under it: from its next billing period. */
  function pricing(row: BusinessRow): HTMLElement {
    const name = row.email || "this account";
    const amount = h("input", { name: "business-new-price", type: "text", inputMode: "decimal", value: (row.priceCents / 100).toFixed(2), autocomplete: "off", ariaLabel: `New monthly price for ${name}` });
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const keep = button("secondary", "Keep", () => {
      asking = null;
      render();
    });
    const go = h("button", { className: "primary", type: "submit", textContent: "Change price" });
    const when = row.periodEnd && (row.state === "ACTIVE" || row.state === "PAST_DUE" || row.state === "CANCELLED") ? `from their next billing period, ${shortDate(row.periodEnd)}` : "from their first payment";
    const el = h(
      "form",
      { className: "row-ask-form", noValidate: true, ariaLabel: `Change ${name}'s price` },
      h("p", { textContent: `${name}'s new monthly price applies ${when}. The period they paid for stays as it was.` }),
      h("label", { className: "field row-price" }, h("span", { textContent: "Monthly price (USD)" }), h("span", { className: "price-input" }, h("span", { className: "price-sign", textContent: "$", ariaHidden: "true" }), amount)),
      problem,
      h("div", { className: "account-actions" }, keep, go),
    );
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      const cents = centsOf(amount.value);
      if (cents === null) {
        problem.hidden = false;
        problem.textContent = "Enter a monthly price of at least $1.00.";
        amount.focus();
        return;
      }
      go.disabled = true;
      keep.disabled = true;
      api.changeBusinessPrice(row.userId, cents).then(
        (next) => {
          asking = null;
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
    return h("li", { className: "row-confirm row-ask" }, el);
  }

  /** Asks before `row`'s access is ended, saying what each way does: at its paid period's end, or now. */
  function ending(row: BusinessRow): HTMLElement {
    const name = row.email || "this account";
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const paid = row.state !== "INVITED" && ahead(row.periodEnd);
    const keep = button("secondary", "Keep", () => {
      asking = null;
      render();
    });
    const end = (when: "period_end" | "now", go: HTMLButtonElement) => {
      for (const b of [keep, ...buttons]) b.disabled = true;
      go.textContent = "Ending…";
      api.endBusiness(row.userId, when).then(
        (next) => {
          asking = null;
          shown(next);
        },
        (err) => {
          for (const b of [keep, ...buttons]) b.disabled = false;
          go.textContent = go.dataset.label ?? go.textContent;
          problem.hidden = false;
          problem.textContent = cleanError(err);
        },
      );
    };
    const labelled = (className: string, text: string, when: "period_end" | "now") => {
      const b = h("button", { className, type: "button", textContent: text });
      b.dataset.label = text;
      b.addEventListener("click", () => end(when, b));
      return b;
    };
    // Paid ahead and not ending yet: at the period's end, or now; otherwise there is nothing to run on.
    const atEnd = paid && !row.endedAt ? [labelled("secondary", `End ${shortDate(row.periodEnd)}`, "period_end")] : [];
    const now = labelled("secondary danger", paid ? "End now" : row.state === "INVITED" ? "End invitation" : "End access", "now");
    const buttons = [...atEnd, now];
    const text = !paid
      ? `End ${name}'s invitation? They can't subscribe to OneProfile Business after this. You can invite them again later.`
      : row.endedAt
        ? `End ${name}'s Business access now, instead of ${shortDate(row.endsAt)}? It stops working for them at their next request. Nothing is refunded automatically: refund any part owed in Stripe's Dashboard.`
        : `End ${name}'s Business access? On ${shortDate(row.periodEnd)} it ends when the month they paid for does, and they aren't charged again. Now, it stops working at their next request; nothing is refunded automatically: refund any part owed in Stripe's Dashboard.`;
    return h(
      "li",
      { className: "row-confirm", role: "group", ariaLabel: `End ${name}'s access` },
      h("p", { textContent: text }),
      problem,
      h("div", { className: "account-actions" }, keep, ...buttons),
    );
  }

  /** An account's limits changed under its row: the backend's answer, then the accounts listed again. */
  function changingLimits(row: BusinessRow & { limits: NonNullable<BusinessRow["limits"]> }, draft: LimitSettings): HTMLElement {
    return limitsEditor(h, {
      name: row.email || "this account",
      limits: row.limits,
      draft,
      save: async (next) => {
        await api.setLimits(row.userId, next);
        load();
      },
      close: () => {
        asking = null;
        render();
      },
      cleanError,
    });
  }

  /** A group of accounts under its heading: those still open, or those whose access the owner ended. */
  function group(title: string, rows: BusinessRow[]): HTMLElement[] {
    if (!rows.length) return [];
    const items = rows.flatMap((row) => {
      const name = row.email || "Account deleted";
      const [label, tone] = status(row);
      const actions: HTMLElement[] = [];
      let limiting: (() => void) | null = null;
      if (!asking || asking.userId !== row.userId) {
        const ask = (kind: "price" | "end") => () => {
          asking = { userId: row.userId, kind };
          render();
          rest.querySelector<HTMLElement>(kind === "price" ? "[name=business-new-price]" : ".row-confirm .secondary")?.focus();
        };
        limiting = () => {
          asking = { userId: row.userId, kind: "limits", draft: { ...row.limits!.set } };
          limitsOpened();
        };
        if (open(row)) actions.push(button("link", "Change price", ask("price")), button("link danger", "End access", ask("end")));
        else if (ahead(row.endsAt)) actions.push(button("link danger", "End now", ask("end")));
      }
      const item = h(
        "li",
        { className: `tester business-row${open(row) ? "" : " over"}` },
        h(
          "span",
          { className: "tester-text" },
          h("span", { className: "tester-email", textContent: name, title: name }),
          h("span", { className: "tester-detail", textContent: detail(row) }),
          ...(row.note ? [h("span", { className: "tester-detail business-note", textContent: row.note, title: row.note })] : []),
        ),
        h("span", { className: `pill ${tone}`, textContent: label }),
        h("span", { className: "tester-action" }, ...actions),
        ...(row.limits && open(row) ? [limitsRow(h, row.limits, limiting)] : []),
      );
      if (asking?.userId !== row.userId) return [item];
      if (asking.kind === "limits") return row.limits ? [item, changingLimits({ ...row, limits: row.limits }, asking.draft)] : [item];
      return [item, asking.kind === "price" ? pricing(row) : ending(row)];
    });
    return [h("h3", { className: "admin-group" }, h("span", { textContent: title }), h("span", { className: "tab-count", textContent: String(rows.length) })), h("ul", { className: "testers" }, ...items)];
  }

  function list(): HTMLElement[] {
    if (!view || view.state === "unknown") return [h("p", { className: "admin-empty", role: "status", textContent: "Loading Business accounts…" })];
    if (view.state === "offline" && !view.accounts.length) {
      const retry = button("secondary", loading ? "Trying again…" : "Try again", () => load());
      retry.disabled = loading;
      return [h("div", { className: "admin-callout" }, h("p", { textContent: view.problem ?? "OneProfile's server couldn't be reached." }), retry)];
    }
    if (!view.accounts.length) return [h("p", { className: "admin-empty", textContent: "No Business accounts yet. Invite one above at the price you agreed with them." })];
    return [...group("Accounts", view.accounts.filter(open)), ...group("Ended", view.accounts.filter((row) => !open(row)))];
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
    const offline = view?.state === "offline" && view.accounts.length && view.problem ? [h("p", { className: "account-line offline", role: "status", textContent: view.problem })] : [];
    rest.replaceChildren(
      ...(view?.notice ? [h("p", { className: "account-notice", role: "status", textContent: view.notice })] : []),
      ...(view?.issued ? [issuedPassword(view.issued)] : []),
      ...offline,
      h("div", { className: "testers-list" }, ...list()),
    );
    changed();
  }

  function shown(next: BusinessPanelView): void {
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

  api.onBusiness((next) => {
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
      asking = null;
      email = "";
      price = "";
      note = "";
      limits = { ...PLAN_DEFAULT };
      ask++;
      form.replaceChildren();
      if (owner) load();
      else render();
    },
    panel: {
      id: "business",
      title: "Business",
      el: panel,
      badge: () => (view?.state === "ready" || view?.accounts.length ? String(listed()) : ""),
      opened() {
        // Asked again, as accounts subscribe and periods end meanwhile.
        asking = null;
        if (owner) load();
        form.querySelector<HTMLInputElement>("[name=business-email]")?.focus();
      },
      prefill(address) {
        // The invite made again with the address, its price next to type.
        email = address;
        form.replaceChildren();
        render();
        form.querySelector<HTMLInputElement>("[name=business-price]")?.focus();
      },
    },
  };
}
