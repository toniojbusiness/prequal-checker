/**
 * The plans and what each allows (docs/aws-architecture.md, "Plan entitlements"). The table's
 * PLAN#<plan> items hold the limits, so they can change without a deploy; these are the defaults
 * the items are seeded from the first time a plan is asked for, and what a field missing from an
 * item falls back to. An account's own ENTITLEMENTS item overrides any of them.
 */

export const PLANS = ["starter", "pro"] as const;
export type PlanId = (typeof PLANS)[number];

/** What a plan allows. */
export interface Entitlements {
  /** Computers (installations) signed in to the account at once. */
  maxDevices: number;
  /** People's profiles the account may use. */
  maxProfiles: number;
  /** Device removals in any 30 days. */
  swapsPer30Days: number;
  /** How long a trial of the plan lasts. */
  trialHours: number;
}

export const ENTITLEMENT_NAMES = ["maxDevices", "maxProfiles", "swapsPer30Days", "trialHours"] as const satisfies readonly (keyof Entitlements)[];

/** The captain's plans: Starter, 1 computer and 1 person; Pro, 2 and 2; 2 swaps a month each; a 24-hour trial. */
export const PLAN_DEFAULTS: Readonly<Record<PlanId, Readonly<Entitlements>>> = {
  starter: { maxDevices: 1, maxProfiles: 1, swapsPer30Days: 2, trialHours: 24 },
  pro: { maxDevices: 2, maxProfiles: 2, swapsPer30Days: 2, trialHours: 24 },
};

/** The plan every trial is of. */
export const TRIAL_PLAN: PlanId = "pro";

/** The plan a tester is given (roles.ts): Pro's entitlements, never billed. */
export const TESTER_PLAN: PlanId = "pro";

/**
 * What an account may use: its plan's entitlements, each a whole number, or null for no limit at
 * all, as the owner's account has (roles.ts). Every check skips a limit that is null.
 */
export type Limits = { [Name in keyof Entitlements]: number | null };

/** The owner's: nothing limited, and no trial, as the account has none. */
export const NO_LIMITS: Readonly<Limits> = { maxDevices: null, maxProfiles: null, swapsPer30Days: null, trialHours: null };

export function isPlan(value: unknown): value is PlanId {
  return typeof value === "string" && (PLANS as readonly string[]).includes(value);
}

/** The entitlements `item` sets: each that is a whole number of 0 or more, as anything else can't be a limit. */
export function entitlementsIn(item: Record<string, unknown> | null | undefined): Partial<Entitlements> {
  const set: Partial<Entitlements> = {};
  for (const name of ENTITLEMENT_NAMES) {
    const value = item?.[name];
    if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) set[name] = value;
  }
  return set;
}

/** What `plan` allows an account: the code's defaults, then the PLAN# item's values, then the account's own overrides. */
export function entitlementsOf(plan: PlanId, planItem: Record<string, unknown> | null, overrides: Record<string, unknown> | null): Entitlements {
  return { ...PLAN_DEFAULTS[plan], ...entitlementsIn(planItem), ...entitlementsIn(overrides) };
}
