import type { LimitSettings, TesterRow, TestersView } from "../../shared/types";
import { ApiError, type ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { InviteTester, Tester, TesterCancelled, TesterGranted, TesterList } from "./contract";
import { defaultsOf, limitsViewOf } from "./limitsService";

/** Nothing known: not asked yet, or not the owner's account. */
export const UNKNOWN_TESTERS: TestersView = { state: "unknown", testers: [], problem: null, notice: null, issued: null, defaults: null };

/**
 * The owner's testers (docs/api-contract.md, the /admin/testers routes), for the owner's Testers
 * card: listed, invited by email with their people and computers (docs/profile-limits.md; a new
 * account's temporary password shown to the owner once, to hand on: no email is sent), cancelled. A display of the backend's answers: the backend refuses
 * every one of these for any account but the owner's, so nothing here decides who may.
 *
 * The temporary password is kept in this view alone, in memory, until the owner closes it or does
 * anything else: never written to disk or logged.
 */
export class TesterService {
  private view: TestersView = UNKNOWN_TESTERS;
  private readonly listeners = new Set<(view: TestersView) => void>();

  constructor(
    private readonly api: ApiClient | null,
    private readonly signedIn: () => boolean = () => true,
  ) {}

  /** Tells `listener` of each new view. */
  onChange(listener: (view: TestersView) => void): void {
    this.listeners.add(listener);
  }

  /** The testers as the backend lists them now. Never throws: offline, or refused, the view says so. */
  async current(): Promise<TestersView> {
    if (!this.api || !this.signedIn()) return this.set(UNKNOWN_TESTERS);
    try {
      const listed = await this.list();
      return this.set({ ...UNKNOWN_TESTERS, state: "ready", testers: rowsOf(listed.testers), defaults: defaultsOf(listed.defaults) });
    } catch (err) {
      return this.set({ ...this.view, state: this.view.state === "ready" ? "ready" : "offline", problem: problemOf(err), notice: null, issued: null });
    }
  }

  /** Invites `email` as a tester until `endsAt` (an ISO time), or until cancelled (null), with `limits` (none: as they are). A refusal throws, in words. */
  async invite(email: string, endsAt: string | null, limits: LimitSettings | null = null): Promise<TestersView> {
    const address = String(email ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new Error("Enter the tester's email address.");
    if (endsAt !== null && !(Date.parse(endsAt) > Date.now())) throw new Error("Pick an end date after today, or leave it empty for no end.");
    let answer: TesterGranted;
    try {
      answer = await this.grant({ email: address, ...(endsAt ? { endsAt } : {}), ...(limits ? { limits } : {}) });
    } catch (err) {
      throw new Error(problemOf(err));
    }
    const who = answer.tester.email ?? address;
    const password = answer.invited && typeof answer.temporaryPassword === "string" ? answer.temporaryPassword : null;
    if (password) return this.refreshed(answer.tester, `Invited ${who}.`, { email: who, password });
    const notice = answer.tester.signedIn
      ? `${who} already has an account: it's now a tester's, with its own password.`
      : `${who} was invited before and hasn't signed in yet: they use the temporary password shown then. For a new one, run npm run admin -- temporary-password ${who}.`;
    return this.refreshed(answer.tester, notice);
  }

  /** The temporary password shown now, for the clipboard (main.ts): null when none is. */
  issuedPassword(): string | null {
    return this.view.issued?.password ?? null;
  }

  /** Closes the temporary password shown: it is forgotten. */
  dismissPassword(): TestersView {
    return this.set({ ...this.view, issued: null, notice: null });
  }

  /** Cancels a tester's access, which ends at their next request. A refusal throws, in words. */
  async cancel(userId: string): Promise<TestersView> {
    let answer: TesterCancelled;
    try {
      answer = await this.revoke(userId);
    } catch (err) {
      throw new Error(problemOf(err));
    }
    return this.refreshed(answer.tester, `Ended ${answer.tester.email ?? "the tester"}'s access.`);
  }

  /** Forgets what was known: signed out. */
  reset(): void {
    this.set(UNKNOWN_TESTERS);
  }

  /** GET /admin/testers. */
  async list(): Promise<TesterList> {
    return backendNeeded(this.api).get("/admin/testers", { timeoutMs: 8000, retries: 1 });
  }

  /** POST /admin/testers. */
  async grant(request: InviteTester): Promise<TesterGranted> {
    return backendNeeded(this.api).post("/admin/testers", request);
  }

  /** DELETE /admin/testers/{userId}. */
  async revoke(userId: string): Promise<TesterCancelled> {
    return backendNeeded(this.api).delete(`/admin/testers/${encodeURIComponent(userId)}`);
  }

  /**
   * The list asked again after a change, with `changed` as the answer gave it: the list comes from
   * an index that can lag the write by a moment, so the answer's row stands over the listed one.
   */
  private async refreshed(changed: Tester, notice: string, issued: TestersView["issued"] = null): Promise<TestersView> {
    const listed = await this.current();
    const row = rowsOf([changed]);
    const testers = [...row, ...listed.testers.filter((tester) => tester.userId !== changed.userId)].sort((a, b) => b.grantedAt.localeCompare(a.grantedAt));
    return this.set({ ...listed, state: "ready", testers, problem: null, notice, issued });
  }

  private set(view: TestersView): TestersView {
    this.view = view;
    for (const listener of this.listeners) listener(view);
    return view;
  }
}

/** The listed testers the card can show. */
function rowsOf(testers: Tester[] | undefined): TesterRow[] {
  return (Array.isArray(testers) ? testers : []).flatMap((tester) =>
    typeof tester?.userId === "string" && (tester.state === "ACTIVE" || tester.state === "ENDED" || tester.state === "CANCELLED") && typeof tester.grantedAt === "string"
      ? [
          {
            userId: tester.userId,
            email: typeof tester.email === "string" ? tester.email : "",
            state: tester.state,
            signedIn: tester.signedIn === true,
            grantedAt: tester.grantedAt,
            endsAt: typeof tester.endsAt === "string" ? tester.endsAt : null,
            cancelledAt: typeof tester.cancelledAt === "string" ? tester.cancelledAt : null,
            limits: limitsViewOf(tester.limits),
          },
        ]
      : [],
  );
}

/** A refusal, in words. */
function problemOf(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.kind === "network" || err.kind === "timeout") return "Can't reach OneProfile's server. Check your internet connection and try again.";
    if (err.code === "owner_required") return "Only the owner's account can manage testers.";
    if (err.code === "tester_not_found") return "That tester isn't on the list any more.";
    if (err.code === "device_unregistered") return "This computer isn't added to your account yet. Open the Account card to add it, then try again.";
    if (err.code === "tester_is_owner") return "That's your own account.";
    if (err.code === "tester_email_invalid") return "That email address can't be used for an account.";
    if (err.code === "tester_end_past") return "Pick an end date after today, or leave it empty for no end.";
    if (err.code === "bad_request") return "Check the email address, the end date and the limits.";
  }
  return "That didn't work. Try again in a moment.";
}
