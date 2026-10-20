import type { AccountLimitsView, LimitDefaults, LimitSetting, LimitSettings } from "../../shared/types";
import { ApiError, type ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { LimitsChanged } from "./contract";

/**
 * An account's limits on people and computers (docs/profile-limits.md), as the owner's Admin panels
 * show and set them (POST /admin/accounts/{userId}/limits, and each list's `limits`): the backend's
 * answers made safe to show. The backend alone decides: it refuses every change for any account but
 * the owner's, and the app never works a limit out itself.
 */

/** The most a limit may be set to, as the backend takes it. */
export const MOST_LIMIT = 999;

/** A limit as the backend sends one: a whole number of 0 or more, or null for any number; undefined for anything else. */
function amountOf(value: unknown): number | null | undefined {
  if (value === null) return null;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

/** A limit as the owner set it: a number, null for any number, or "plan"; undefined for anything else. */
export function settingOf(value: unknown): LimitSetting | undefined {
  return value === "plan" ? "plan" : amountOf(value);
}

/** What the owner may send: each a number from 1 to MOST_LIMIT, null, or "plan"; null for anything else. */
export function settingsOf(value: unknown): LimitSettings | null {
  const given = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const ok = (setting: unknown): setting is LimitSetting => setting === null || setting === "plan" || (typeof setting === "number" && Number.isSafeInteger(setting) && setting >= 1 && setting <= MOST_LIMIT);
  return ok(given.maxProfiles) && ok(given.maxDevices) ? { maxProfiles: given.maxProfiles, maxDevices: given.maxDevices } : null;
}

/** Defaults as the backend sends them; null where they aren't. */
export function defaultsOf(value: unknown): LimitDefaults | null {
  const given = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  const maxProfiles = amountOf(given?.maxProfiles);
  const maxDevices = amountOf(given?.maxDevices);
  return maxProfiles === undefined || maxDevices === undefined ? null : { maxProfiles, maxDevices };
}

/** An account's limits as the backend sends them (`limits`); null where they aren't (a backend before them). */
export function limitsViewOf(value: unknown): AccountLimitsView | null {
  if (!value || typeof value !== "object") return null;
  const given = value as Record<string, unknown>;
  const set = given.set && typeof given.set === "object" ? (given.set as Record<string, unknown>) : null;
  const maxProfiles = amountOf(given.maxProfiles);
  const maxDevices = amountOf(given.maxDevices);
  const setProfiles = settingOf(set?.maxProfiles);
  const setDevices = settingOf(set?.maxDevices);
  const defaults = defaultsOf(given.defaults);
  const count = (n: unknown) => (typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : 0);
  if (maxProfiles === undefined || maxDevices === undefined || setProfiles === undefined || setDevices === undefined || !defaults) return null;
  return { maxProfiles, maxDevices, set: { maxProfiles: setProfiles, maxDevices: setDevices }, defaults, profiles: count(given.profiles), computers: count(given.computers) };
}

export class LimitsService {
  constructor(
    private readonly api: ApiClient | null,
    private readonly signedIn: () => boolean = () => true,
  ) {}

  /** Sets `userId`'s limits, the account's limits after answered. A refusal throws, in words. */
  async set(userId: string, settings: LimitSettings): Promise<AccountLimitsView> {
    if (!this.api || !this.signedIn()) throw new Error("Sign in to the owner's account first.");
    let answer: LimitsChanged;
    try {
      answer = await backendNeeded(this.api).post<LimitsChanged>(`/admin/accounts/${encodeURIComponent(userId)}/limits`, settings);
    } catch (err) {
      throw new Error(problemOf(err));
    }
    const limits = limitsViewOf(answer?.account?.limits);
    if (!limits) throw new Error("The limits were saved, but OneProfile's server answered something unexpected: open the panel again to see them.");
    return limits;
  }
}

/** A refusal, in words. */
function problemOf(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.kind === "network" || err.kind === "timeout") return "Can't reach OneProfile's server. Check your internet connection and try again.";
    if (err.code === "owner_required") return "Only the owner's account can change an account's limits.";
    if (err.code === "account_not_found") return "That account isn't in OneProfile's sign-in any more.";
    if (err.code === "limits_owner") return "Your own account has no limits.";
    if (err.code === "device_unregistered") return "This computer isn't added to your account yet. Open the Account card to add it, then try again.";
    if (err.code === "bad_request") return "Choose each limit from its list.";
  }
  return "That didn't work. Try again in a moment.";
}
