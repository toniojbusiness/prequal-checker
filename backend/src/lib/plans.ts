/**
 * The plans and what each allows (docs/aws-architecture.md, "Plan entitlements"). The table's
 * PLAN#<plan> items hold the limits, so they can change without a deploy; these are the defaults
 * the items are seeded from the first time a plan is asked for, and what a field missing from an
 * item falls back to. An account's own ENTITLEMENTS item overrides any of them.
 */

export const PLANS = ["pro", "run", "business"] as const;
export type PlanId = (typeof PLANS)[number];

/** What a plan allows: each null for no limit at all (OneProfile Business's, and Run's people). */
export interface Entitlements {
  /** Computers (installations) signed in to the account at once. */
  maxDevices: number | null;
  /** People's profiles the account may use; null for any number (OneProfile Run's: each profile's runs are charged). */
  maxProfiles: number | null;
  /** Device removals in any 30 days. */
  swapsPer30Days: number | null;
}

export const ENTITLEMENT_NAMES = ["maxDevices", "maxProfiles", "swapsPer30Days"] as const satisfies readonly (keyof Entitlements)[];

/**
 * The captain's plans: OneProfile Pro, monthly, 2 computers and 2 people; OneProfile Run, charged
 * by the run as each starts (runs.ts), 1 computer and any number of people, as each profile's runs
 * are its own; 2 swaps a month each. OneProfile Business, by the owner's invitation alone at a price
 * agreed per account (business.ts): no limit on computers, people or swaps, and its computers may
 * each hold a session at once (BUSINESS_PLAN). A `trialHours` left on a PLAN# or ENTITLEMENTS item
 * from the 24-hour trial is never read: the trial is TRIAL_SIGNUPS sign-ups now.
 */
export const PLAN_DEFAULTS: Readonly<Record<PlanId, Readonly<Entitlements>>> = {
  pro: { maxDevices: 2, maxProfiles: 2, swapsPer30Days: 2 },
  run: { maxDevices: 1, maxProfiles: null, swapsPer30Days: 2 },
  business: { maxDevices: null, maxProfiles: null, swapsPer30Days: null },
};

/** The plan charged by the run: each run it starts is charged on the account's saved card before it starts (runs.ts). */
export const RUN_PLAN = "run" satisfies PlanId;

/**
 * OneProfile Business: only an account the owner invited may have it (business.ts), and the one
 * plan whose computers each hold a session of their own, all at once: the one-session lease
 * (session.ts) doesn't apply to it.
 */
export const BUSINESS_PLAN = "business" satisfies PlanId;

/**
 * The free trial (docs/aws-architecture.md, "The free trial"): once an account and once a computer,
 * of TRIAL_PLAN's computers, for TRIAL_PROFILES profile and TRIAL_SIGNUPS sign-ups (sign-up and
 * simple sign-up sites alone: prequalifications and quotes need a plan). Each sign-up takes a slot
 * as it starts (POST /trial/signups), one a site and profile, so running a site again takes none.
 */
export const TRIAL_PLAN: PlanId = "pro";

/** The sign-ups a trial has: written on its TRIAL item as it starts, so a trial keeps the number it began with. */
export const TRIAL_SIGNUPS = 30;

/** The profiles a trial may use: one. */
export const TRIAL_PROFILES = 1;

/**
 * How long a trial whose last sign-up was taken still lets the account in, so the sign-ups running
 * then (a YOLO run's other lanes, the last one's emailed code) can finish; none can start.
 */
export const TRIAL_FINISH_MINUTES = 60;

/** The plan a tester is given (roles.ts): Pro's entitlements, never billed. */
export const TESTER_PLAN: PlanId = "pro";

/**
 * What an account may use: its plan's entitlements, each a whole number, or null for no limit at
 * all, as the owner's account has (roles.ts). Every check skips a limit that is null.
 */
export type Limits = Entitlements;

/** The owner's: nothing limited. */
export const NO_LIMITS: Readonly<Limits> = { maxDevices: null, maxProfiles: null, swapsPer30Days: null };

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
