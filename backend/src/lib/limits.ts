import { limitsWith } from "./accountCheck.ts";
import type { AccountRecord, Accounts } from "./accounts.ts";
import { type AccountStatus, accountStatus } from "./accountState.ts";
import { BUSINESS_PLAN, entitlementsIn, type OwnerLimit, TESTER_PLAN } from "./plans.ts";

/**
 * The limits the owner sets an account from the Admin panels (docs/profile-limits.md): how many
 * people's profiles it may have, and how many computers, each an override of its plan's (or a
 * tester's own, TESTER_ENTITLEMENTS) in the account's ENTITLEMENTS item, which every request reads
 * (accountCheck.ts, limitsOf). The owner's account has none. Pure: the same items always give the
 * same answer.
 */

/** What a limit is set to: a number, null for any number, or "plan" for none set, the plan's (or a tester's own). */
export type LimitSetting = number | null | "plan";
export type LimitSettings = Record<OwnerLimit, LimitSetting>;

/** The most the panels may set a limit to: far more than any account has. */
export const MOST_LIMIT = 999;

/** A limit as the routes take one: a whole number from 1 to MOST_LIMIT, null (any number) or "plan"; undefined for anything else. */
export function limitSettingOf(value: unknown): LimitSetting | undefined {
  if (value === null || value === "plan") return value;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= MOST_LIMIT ? value : undefined;
}

/** Both limits as the routes take them, `{"maxProfiles": …, "maxDevices": …}` (limitSettingOf each); null for a body that isn't that. */
export function limitSettingsOf(value: unknown): LimitSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const given = value as Record<string, unknown>;
  const maxProfiles = limitSettingOf(given.maxProfiles);
  const maxDevices = limitSettingOf(given.maxDevices);
  return maxProfiles === undefined || maxDevices === undefined ? null : { maxProfiles, maxDevices };
}

/** What the account's ENTITLEMENTS item (`overrides`) sets of the two: each override, "plan" for none. */
export function settingsIn(overrides: Record<string, unknown> | null): LimitSettings {
  const set = entitlementsIn(overrides);
  return { maxProfiles: set.maxProfiles !== undefined ? set.maxProfiles : "plan", maxDevices: set.maxDevices !== undefined ? set.maxDevices : "plan" };
}

/** A limit as an AUDIT record says it: the number, "none" for any number, or "plan". */
export function audited(setting: LimitSetting): number | "none" | "plan" {
  return setting === null ? "none" : setting;
}

/** An account's limits as the Admin panels show them (docs/api-contract.md, `limits`). */
export interface LimitsView {
  /** What applies now: the overrides over its plan's, or a tester's own; null for any number. An account with no plan has its overrides alone. */
  maxProfiles: number | null;
  maxDevices: number | null;
  /** What the owner (or the admin script) set. */
  set: LimitSettings;
  /** What applies with none set: the plan's, or a tester's own ("Plan default" in the panels). */
  defaults: { maxProfiles: number | null; maxDevices: number | null };
  /** Its people, claimed on every computer, and its computers in use (ACTIVE devices). */
  profiles: number;
  computers: number;
}

/**
 * `record`'s limits, for an account in `status` (accountState.ts), with its plan's PLAN# item
 * (`planItem`: null for the code's defaults, or where none is needed).
 */
export function limitsView(record: AccountRecord, status: Pick<AccountStatus, "role" | "plan">, planItem: Record<string, unknown> | null): LimitsView {
  const set = settingsIn(record.entitlements);
  const planned = status.plan || status.role === "owner";
  const applied = planned ? limitsWith(status, planItem, record.entitlements) : null;
  const plain = planned ? limitsWith(status, planItem, null) : null;
  const value = (name: OwnerLimit) => (applied ? applied[name] : set[name] === "plan" ? null : set[name]);
  return {
    maxProfiles: value("maxProfiles"),
    maxDevices: value("maxDevices"),
    set,
    defaults: { maxProfiles: plain?.maxProfiles ?? null, maxDevices: plain?.maxDevices ?? null },
    profiles: Number(record.account?.activeProfiles ?? 0),
    computers: record.devices.filter((device) => device.status === "ACTIVE").length,
  };
}

/** `record`'s limits at `now` (limitsView), its plan's PLAN# item read from `table` where it counts. */
export async function limitsOfAccount(table: Pick<Accounts, "planItem">, record: AccountRecord, now: Date): Promise<LimitsView> {
  const status = accountStatus(record, now);
  return limitsView(record, status, status.plan && status.role !== "tester" ? await table.planItem(status.plan) : null);
}

/** What a new account's limits are with none set (`defaults` of a list's answer): a tester's own, or Business's (its PLAN# item, `planItem`). */
export function defaultsOf(basis: "tester" | "business", planItem: Record<string, unknown> | null): LimitsView["defaults"] {
  const plain = limitsWith(basis === "tester" ? { role: "tester", plan: TESTER_PLAN } : { role: null, plan: BUSINESS_PLAN }, planItem, null);
  return { maxProfiles: plain.maxProfiles, maxDevices: plain.maxDevices };
}
