import type { BusinessPanelView, BusinessRow, LimitSettings } from "../../shared/types";
import { ApiError, type ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { BusinessAccount, BusinessChanged, BusinessInvited, BusinessList, InviteBusiness } from "./contract";
import { defaultsOf, limitsViewOf } from "./limitsService";

/** Nothing known: not asked yet, or not the owner's account. */
export const UNKNOWN_BUSINESS: BusinessPanelView = { state: "unknown", accounts: [], problem: null, notice: null, issued: null, defaults: null };

/** The least and most a Business month may cost, in US cents, as the backend takes them: $1 to $999,999.99. */
export const BUSINESS_MIN_CENTS = 100;
export const BUSINESS_MAX_CENTS = 99_999_999;

/** The longest note the owner may keep on an account. */
export const NOTE_LENGTH = 200;

/** How long a request that makes Stripe's calls may take. */
const STRIPE_TIMEOUT_MS = 30_000;

/**
 * The owner's OneProfile Business accounts (docs/api-contract.md, the /admin/business routes), for
 * the Admin view's Business panel: listed, invited by email at a monthly price with its people and
 * computers (docs/profile-limits.md; a new account's temporary password shown to the owner once, to
 * hand on: no email is sent), a price changed from
 * the next billing period, access ended at the period's end or now. A display of the backend's
 * answers: the backend refuses every one of these for any account but the owner's, so nothing here
 * decides who may.
 *
 * The temporary password is kept in this view alone, in memory, until the owner closes it or does
 * anything else: never written to disk or logged.
 */
export class BusinessService {
  private view: BusinessPanelView = UNKNOWN_BUSINESS;
  private readonly listeners = new Set<(view: BusinessPanelView) => void>();

  constructor(
    private readonly api: ApiClient | null,
    private readonly signedIn: () => boolean = () => true,
  ) {}

  /** Tells `listener` of each new view. */
  onChange(listener: (view: BusinessPanelView) => void): void {
    this.listeners.add(listener);
  }

  /** The accounts as the backend lists them now. Never throws: offline, or refused, the view says so. */
  async current(): Promise<BusinessPanelView> {
    if (!this.api || !this.signedIn()) return this.set(UNKNOWN_BUSINESS);
    try {
      const listed = await this.list();
      return this.set({ ...UNKNOWN_BUSINESS, state: "ready", accounts: rowsOf(listed.business), defaults: defaultsOf(listed.defaults) });
    } catch (err) {
      return this.set({ ...this.view, state: this.view.state === "ready" ? "ready" : "offline", problem: problemOf(err), notice: null, issued: null });
    }
  }

  /** Invites `email` to Business at `priceCents` a month, with the owner's `note` ("" for none) and `limits` (none: as they are). A refusal throws, in words. */
  async invite(email: string, priceCents: number, note: string, limits: LimitSettings | null = null): Promise<BusinessPanelView> {
    const address = String(email ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new Error("Enter the account's email address.");
    if (!validPrice(priceCents)) throw new Error(PRICE_PROBLEM);
    const text = String(note ?? "").trim();
    if (text.length > NOTE_LENGTH) throw new Error(`Keep the note to ${NOTE_LENGTH} characters.`);
    let answer: BusinessInvited;
    try {
      answer = await this.grant({ email: address, priceCents, ...(text ? { note: text } : {}), ...(limits ? { limits } : {}) });
    } catch (err) {
      throw new Error(problemOf(err));
    }
    const who = answer.business.email ?? address;
    const password = answer.invited && typeof answer.temporaryPassword === "string" ? answer.temporaryPassword : null;
    if (password) return this.refreshed(answer.business, `Invited ${who} to Business.`, { email: who, password });
    const notice = answer.business.signedIn
      ? `${who} already has an account: it's invited to Business, with its own password.`
      : `${who} was invited before and hasn't signed in yet: they use the temporary password shown then. For a new one, run npm run admin -- temporary-password ${who}.`;
    return this.refreshed(answer.business, notice);
  }

  /** Changes an account's monthly price, from its next billing period. A refusal throws, in words. */
  async changePrice(userId: string, priceCents: number): Promise<BusinessPanelView> {
    if (!validPrice(priceCents)) throw new Error(PRICE_PROBLEM);
    let answer: BusinessChanged;
    try {
      answer = await this.price(userId, priceCents);
    } catch (err) {
      throw new Error(problemOf(err));
    }
    const who = answer.business.email ?? "The account";
    return this.refreshed(answer.business, `${who} pays ${dollars(answer.business.priceCents)} a month from ${answer.business.periodEnd ? `its next billing period, ${day(answer.business.periodEnd)}` : "its first payment"}.`);
  }

  /** Ends an account's access, at its paid period's end or now. A refusal throws, in words. */
  async end(userId: string, when: "period_end" | "now"): Promise<BusinessPanelView> {
    let answer: BusinessChanged;
    try {
      answer = await this.close(userId, when);
    } catch (err) {
      throw new Error(problemOf(err));
    }
    const who = answer.business.email ?? "the account";
    const ends = answer.business.endsAt && Date.parse(answer.business.endsAt) > Date.now() ? day(answer.business.endsAt) : null;
    return this.refreshed(answer.business, ends ? `${who}'s Business access ends ${ends}.` : `Ended ${who}'s Business access.`);
  }

  /** The temporary password shown now, for the clipboard (main.ts): null when none is. */
  issuedPassword(): string | null {
    return this.view.issued?.password ?? null;
  }

  /** Closes the temporary password shown: it is forgotten. */
  dismissPassword(): BusinessPanelView {
    return this.set({ ...this.view, issued: null, notice: null });
  }

  /** Forgets what was known: signed out. */
  reset(): void {
    this.set(UNKNOWN_BUSINESS);
  }

  /** GET /admin/business. */
  async list(): Promise<BusinessList> {
    return backendNeeded(this.api).get("/admin/business", { timeoutMs: 8000, retries: 1 });
  }

  /** POST /admin/business. */
  async grant(request: InviteBusiness): Promise<BusinessInvited> {
    return backendNeeded(this.api).post("/admin/business", request, { timeoutMs: STRIPE_TIMEOUT_MS });
  }

  /** POST /admin/business/{userId}/price. */
  async price(userId: string, priceCents: number): Promise<BusinessChanged> {
    return backendNeeded(this.api).post(`/admin/business/${encodeURIComponent(userId)}/price`, { priceCents }, { timeoutMs: STRIPE_TIMEOUT_MS });
  }

  /** POST /admin/business/{userId}/end. */
  async close(userId: string, when: "period_end" | "now"): Promise<BusinessChanged> {
    return backendNeeded(this.api).post(`/admin/business/${encodeURIComponent(userId)}/end`, { when }, { timeoutMs: STRIPE_TIMEOUT_MS });
  }

  /**
   * The list asked again after a change, with `changed` as the answer gave it: the list comes from
   * an index that can lag the write by a moment, so the answer's row stands over the listed one.
   */
  private async refreshed(changed: BusinessAccount, notice: string, issued: BusinessPanelView["issued"] = null): Promise<BusinessPanelView> {
    const listed = await this.current();
    const accounts = [...rowsOf([changed]), ...listed.accounts.filter((row) => row.userId !== changed.userId)].sort((a, b) => b.invitedAt.localeCompare(a.invitedAt));
    return this.set({ ...listed, state: "ready", accounts, problem: null, notice, issued });
  }

  private set(view: BusinessPanelView): BusinessPanelView {
    this.view = view;
    for (const listener of this.listeners) listener(view);
    return view;
  }
}

const PRICE_PROBLEM = "Enter a monthly price of at least $1.00.";

/** Whether `cents` is a price the backend takes. */
function validPrice(cents: unknown): cents is number {
  return typeof cents === "number" && Number.isSafeInteger(cents) && cents >= BUSINESS_MIN_CENTS && cents <= BUSINESS_MAX_CENTS;
}

/** What `cents` comes to, in dollars: "$1,250.00". */
const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A day, as the notices say it: "Nov 13". */
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** The listed accounts the panel can show. */
function rowsOf(accounts: BusinessAccount[] | undefined): BusinessRow[] {
  const time = (value: unknown) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null);
  return (Array.isArray(accounts) ? accounts : []).flatMap((account) =>
    typeof account?.userId === "string" && ["INVITED", "ACTIVE", "PAST_DUE", "CANCELLED"].includes(account.state) && typeof account.invitedAt === "string" && validPrice(account.priceCents)
      ? [
          {
            userId: account.userId,
            email: typeof account.email === "string" ? account.email : "",
            state: account.state,
            signedIn: account.signedIn === true,
            priceCents: account.priceCents,
            note: typeof account.note === "string" ? account.note : "",
            invitedAt: account.invitedAt,
            periodEnd: time(account.periodEnd),
            endedAt: time(account.endedAt),
            endsAt: time(account.endsAt),
            limits: limitsViewOf(account.limits),
          },
        ]
      : [],
  );
}

/** A refusal, in words. */
function problemOf(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.kind === "network" || err.kind === "timeout") return "Can't reach OneProfile's server. Check your internet connection and try again.";
    if (err.code === "owner_required") return "Only the owner's account can manage Business accounts.";
    if (err.code === "business_not_found") return "That account isn't on the list any more.";
    if (err.code === "device_unregistered") return "This computer isn't added to your account yet. Open the Account card to add it, then try again.";
    if (err.code === "business_is_owner") return "That's your own account.";
    if (err.code === "business_email_invalid") return "That email address can't be used for an account.";
    if (err.code === "business_is_tester") return "That account is a tester's. End its tester access first, then invite it.";
    if (err.code === "business_exists") return "That account is invited already. Change its price from the list instead.";
    if (err.code === "business_has_subscription") return "That account has a OneProfile Pro subscription on. Invite it once that ends.";
    if (err.code === "business_ended") return "That account's Business access was ended. Invite it again for a new price.";
    if (err.code === "business_changed") return "That account changed meanwhile. Look at the list again.";
    if (err.code === "bad_request") return "Check the email address, the price, the note and the limits.";
  }
  return "That didn't work. Try again in a moment.";
}
