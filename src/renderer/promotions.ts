import { discountWords } from "../shared/plan";
import type { Api, NewPromotion, PlanView, PromotionRow, PromotionsPanelView } from "../shared/types";
import type { AdminPanel } from "./admin";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** An amount off as the owner types it ("10", "$12.50", "1,000"), in US cents; null for anything that isn't at least $0.01. */
export function amountOffOf(typed: string): number | null {
  const text = typed.trim().replace(/^\$\s*/, "").replace(/,(?=\d{3}(\D|$))/g, "");
  if (!/^\d{0,6}(\.\d{1,2})?$/.test(text) || !/\d/.test(text)) return null;
  const [whole = "", part = ""] = text.split(".");
  const cents = Number(whole || "0") * 100 + Number(part.padEnd(2, "0"));
  return cents >= 1 ? cents : null;
}

/**
 * The owner's promo codes, the Admin view's Promotions panel (docs/api-contract.md, the
 * /admin/promotions routes): asked for only while the backend says the signed-in account is the
 * owner's (`show`), and again each time the panel opens. A code, its discount (a percent or an
 * amount off), how long it lasts (once, or for some months), and, if given, its last day and how
 * many times it may be used make one in Stripe: Pro's and Business's checkouts take it, and a
 * OneProfile Run account enters it on its Account card. The codes are listed, those still active
 * first, each with how often it was used and End, asked under its row. The backend decides each
 * action: this panel only says what it answered.
 */
export function initPromotions(api: Api, h: H, panel: HTMLElement, cleanError: (err: unknown) => string, changed: () => void = () => undefined): { show(plan: PlanView | null): void; panel: AdminPanel } {
  const summary = panel.querySelector<HTMLElement>("#promotions-summary")!;
  const body = panel.querySelector<HTMLElement>("#promotions-body")!;
  const form = h("div", { className: "invite" });
  const rest = h("div", { className: "testers-rest" });
  body.replaceChildren(form, rest);
  let owner = false;
  let view: PromotionsPanelView | null = null;
  /** The code whose end is being asked under its row. */
  let ending: string | null = null;
  /** What the owner typed, kept across a re-render. */
  const typed = { code: "", amount: "", unit: "percent" as "percent" | "amount", duration: "once" as "once" | "repeating", months: "3", lastDay: "", most: "" };
  let ask = 0;
  let loading = false;

  const button = (className: string, text: string, onClick: () => void) => {
    const b = h("button", { className, type: "button", textContent: text });
    b.addEventListener("click", onClick);
    return b;
  };
  const shortDate = (iso: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
  const active = (row: PromotionRow) => row.state === "ACTIVE";

  function load(): void {
    const mine = ++ask;
    loading = true;
    render();
    void api.getPromotions().then((next) => {
      if (mine !== ask || !owner) return;
      loading = false;
      view = next;
      render();
    });
  }

  function summaryText(): string {
    if (!view || view.state === "unknown") return "";
    if (!view.promotions.length) return view.state === "offline" ? "" : "None yet";
    const on = view.promotions.filter(active).length;
    const over = view.promotions.length - on;
    return [`${on} active`, ...(over ? [`${over} ended`] : [])].join(" · ");
  }

  /** A code's state, as its pill says it. */
  function status(row: PromotionRow): [string, string] {
    if (row.state === "ACTIVE") return ["Active", "submitted"];
    if (row.state === "USED_UP") return ["Used up", ""];
    if (row.state === "EXPIRED") return ["Expired", ""];
    return ["Ended", ""];
  }

  /** What a code's line says under it: its discount and how long, how often it was used, and when it ends. */
  function detail(row: PromotionRow): string {
    const lasts = row.duration === "once" ? "once" : row.duration === "repeating" ? `${row.months ?? 1} month${row.months === 1 ? "" : "s"}` : "forever";
    const used = row.maxRedemptions !== null ? `${row.redemptions} of ${row.maxRedemptions} used` : `${row.redemptions} used`;
    const ends = row.expiresAt ? (Date.parse(row.expiresAt) > Date.now() ? `until ${shortDate(row.expiresAt)}` : `ended ${shortDate(row.expiresAt)}`) : "";
    return [discountWords(row), lasts, used, ...(ends ? [ends] : [])].join(" · ");
  }

  function makeForm(): HTMLElement {
    const code = h("input", { name: "promotion-code", value: typed.code, autocomplete: "off", spellcheck: false, maxLength: 20, required: true, placeholder: "FIRSTMONTH20" });
    const amount = h("input", { name: "promotion-amount", type: "text", inputMode: "decimal", value: typed.amount, autocomplete: "off", required: true, placeholder: typed.unit === "percent" ? "20" : "10.00" });
    const unit = h("select", { name: "promotion-unit", ariaLabel: "Percent or dollars off" }, h("option", { value: "percent", textContent: "% off" }), h("option", { value: "amount", textContent: "$ off" }));
    unit.value = typed.unit;
    const duration = h("select", { name: "promotion-duration" }, h("option", { value: "once", textContent: "Once" }), h("option", { value: "repeating", textContent: "Several months" }));
    duration.value = typed.duration;
    const months = h("input", { name: "promotion-months", type: "number", min: "1", max: "36", value: typed.months, ariaLabel: "Months" });
    const monthsField = h("label", { className: "field promotion-months" }, h("span", { textContent: "Months" }), months);
    monthsField.hidden = typed.duration !== "repeating";
    const lastDay = h("input", { name: "promotion-last-day", type: "date", value: typed.lastDay });
    const most = h("input", { name: "promotion-most", type: "number", min: "1", value: typed.most, placeholder: "No limit" });
    const submit = h("button", { className: "primary", type: "submit", textContent: "Make code" });
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const el = h(
      "form",
      { className: "invite-form promotion-form", noValidate: true, ariaLabel: "Make a promo code" },
      h("label", { className: "field promotion-code" }, h("span", { textContent: "Code" }), code),
      h("label", { className: "field promotion-amount" }, h("span", { textContent: "Discount" }), h("span", { className: "promotion-discount" }, amount, unit)),
      h("label", { className: "field promotion-duration" }, h("span", { textContent: "Applies" }), duration),
      monthsField,
      h("label", { className: "field promotion-last-day" }, h("span", { textContent: "Last day (optional)" }), lastDay),
      h("label", { className: "field promotion-most" }, h("span", { textContent: "Uses (optional)" }), most),
      h("div", { className: "invite-submit" }, submit),
      h("p", { className: "field-hint invite-hint", textContent: "Customers enter it at Pro's or Business's checkout, and on OneProfile Run under their Account card. Once takes it off the first month or one run; several months, off each month or run for that long. A run is never charged less than $0.50." }),
      problem,
    );
    code.addEventListener("input", () => (typed.code = code.value));
    amount.addEventListener("input", () => (typed.amount = amount.value));
    unit.addEventListener("change", () => {
      typed.unit = unit.value === "amount" ? "amount" : "percent";
      amount.placeholder = typed.unit === "percent" ? "20" : "10.00";
    });
    duration.addEventListener("change", () => {
      typed.duration = duration.value === "repeating" ? "repeating" : "once";
      monthsField.hidden = typed.duration !== "repeating";
    });
    months.addEventListener("input", () => (typed.months = months.value));
    lastDay.addEventListener("input", () => (typed.lastDay = lastDay.value));
    most.addEventListener("input", () => (typed.most = most.value));
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      const say = (text: string | null, focus?: HTMLElement) => {
        problem.hidden = !text;
        problem.textContent = text ?? "";
        focus?.focus();
      };
      if (!/^[A-Za-z0-9][A-Za-z0-9-]{1,18}[A-Za-z0-9]$/.test(code.value.trim())) return say("Enter a code of 3 to 20 letters, numbers or dashes, such as FIRSTMONTH20.", code);
      const percent = typed.unit === "percent";
      const percentOff = percent ? Number(amount.value.trim().replace(/%$/, "")) : null;
      const amountOffCents = percent ? null : amountOffOf(amount.value);
      if (percent ? !(Number.isInteger(percentOff) && percentOff! >= 1 && percentOff! <= 100) : amountOffCents === null) return say(percent ? "Enter a percent off from 1 to 100." : "Enter an amount off, such as 10 or 12.50.", amount);
      const monthCount = typed.duration === "repeating" ? Number(months.value) : null;
      if (monthCount !== null && !(Number.isInteger(monthCount) && monthCount >= 1 && monthCount <= 36)) return say("Enter how many months it applies, 1 to 36.", months);
      const uses = most.value.trim() ? Number(most.value) : null;
      if (uses !== null && !(Number.isInteger(uses) && uses >= 1)) return say("Enter how many times it may be used, or leave it empty for no limit.", most);
      say(null);
      const request: NewPromotion = { code: code.value.trim(), percentOff, amountOffCents, duration: typed.duration, months: monthCount, lastDay: lastDay.value || null, maxRedemptions: uses };
      submit.disabled = true;
      submit.textContent = "Making…";
      api.createPromotion(request).then(
        (next) => {
          Object.assign(typed, { code: "", amount: "", lastDay: "", most: "" });
          form.replaceChildren();
          shown(next);
          form.querySelector<HTMLInputElement>("[name=promotion-code]")?.focus();
        },
        (err) => {
          submit.disabled = false;
          submit.textContent = "Make code";
          say(cleanError(err));
        },
      );
    });
    return el;
  }

  /** Asks before `row` ends: no checkout or run takes it from now; what it gave stays. */
  function endAsked(row: PromotionRow): HTMLElement {
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const keep = button("secondary", "Keep", () => {
      ending = null;
      render();
    });
    const go = button("secondary danger", "End code", () => {
      go.disabled = true;
      keep.disabled = true;
      go.textContent = "Ending…";
      api.endPromotion(row.id).then(
        (next) => {
          ending = null;
          shown(next);
        },
        (err) => {
          go.disabled = false;
          keep.disabled = false;
          go.textContent = "End code";
          problem.hidden = false;
          problem.textContent = cleanError(err);
        },
      );
    });
    return h(
      "li",
      { className: "row-confirm", role: "group", ariaLabel: `End ${row.code}` },
      h("p", { textContent: `End ${row.code}? No checkout or run takes it from now. Discounts it already gave run their course.` }),
      problem,
      h("div", { className: "account-actions" }, keep, go),
    );
  }

  function group(title: string, rows: PromotionRow[]): HTMLElement[] {
    if (!rows.length) return [];
    const items = rows.flatMap((row) => {
      const [label, tone] = status(row);
      const actions = active(row) && ending !== row.id ? [button("link danger", "End", () => {
        ending = row.id;
        render();
        rest.querySelector<HTMLElement>(".row-confirm .secondary")?.focus();
      })] : [];
      const item = h(
        "li",
        { className: `tester promotion-row${active(row) ? "" : " over"}` },
        h("span", { className: "tester-text" }, h("span", { className: "tester-email promotion-code-name", textContent: row.code, title: row.code }), h("span", { className: "tester-detail", textContent: detail(row) })),
        h("span", { className: `pill ${tone}`, textContent: label }),
        h("span", { className: "tester-action" }, ...actions),
      );
      return ending === row.id ? [item, endAsked(row)] : [item];
    });
    return [h("h3", { className: "admin-group" }, h("span", { textContent: title }), h("span", { className: "tab-count", textContent: String(rows.length) })), h("ul", { className: "testers" }, ...items)];
  }

  function list(): HTMLElement[] {
    if (!view || view.state === "unknown") return [h("p", { className: "admin-empty", role: "status", textContent: "Loading promo codes…" })];
    if (view.state === "offline" && !view.promotions.length) {
      const retry = button("secondary", loading ? "Trying again…" : "Try again", load);
      retry.disabled = loading;
      return [h("div", { className: "admin-callout" }, h("p", { textContent: view.problem ?? "OneProfile's server couldn't be reached." }), retry)];
    }
    if (!view.promotions.length) return [h("p", { className: "admin-empty", textContent: "No promo codes yet. Make one above, such as FIRSTMONTH20 for 20% off the first month." })];
    return [...group("Active", view.promotions.filter(active)), ...group("Ended", view.promotions.filter((row) => !active(row)))];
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
    if (!form.childElementCount) form.append(makeForm());
    const offline = view?.state === "offline" && view.promotions.length && view.problem ? [h("p", { className: "account-line offline", role: "status", textContent: view.problem })] : [];
    rest.replaceChildren(...(view?.notice ? [h("p", { className: "account-notice", role: "status", textContent: view.notice })] : []), ...offline, h("div", { className: "testers-list" }, ...list()));
    changed();
  }

  function shown(next: PromotionsPanelView): void {
    ask++;
    loading = false;
    view = next;
    render();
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

  api.onPromotions((next) => {
    if (owner) shown(next);
  });
  api.onDevices((devices) => {
    if (owner && devices.state === "active" && view?.state !== "ready") load();
  });

  return {
    show(plan) {
      const now = plan?.role === "owner" && plan.allowed;
      if (now === owner) return;
      owner = now;
      view = null;
      ending = null;
      ask++;
      form.replaceChildren();
      if (owner) load();
      else render();
    },
    panel: {
      id: "promotions",
      title: "Promotions",
      el: panel,
      badge: () => (view?.state === "ready" || view?.promotions.length ? String(view.promotions.filter(active).length) : ""),
      opened() {
        ending = null;
        if (owner) load();
        form.querySelector<HTMLInputElement>("[name=promotion-code]")?.focus();
      },
    },
  };
}
