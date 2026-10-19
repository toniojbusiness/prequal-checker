/**
 * The plans and what each allows (docs/aws-architecture.md, "Plan entitlements"). The table's
 * PLAN#<plan> items hold the limits, so they can change without a deploy; these are the defaults
 * the items are seeded from the first time a plan is asked for, and what a field missing from an
 * item falls back to. An account's own ENTITLEMENTS item overrides any of them.
 */

export const PLANS = ["pro", "run", "business"] as const;
export type PlanId = (typeof PLANS)[number];

/** What a plan allows: each null for no limit at all (OneProfile Business's, and every plan's people). */
export interface Entitlements {
  /** Computers (installations) signed in to the account at once. */
  maxDevices: number | null;
  /** People's profiles the account may use; null for any number (every plan's: a tester's alone has a limit, TESTER_ENTITLEMENTS). */
  maxProfiles: number | null;
  /** Device removals in any 30 days. */
  swapsPer30Days: number | null;
}

export const ENTITLEMENT_NAMES = ["maxDevices", "maxProfiles", "swapsPer30Days"] as const satisfies readonly (keyof Entitlements)[];

/** The limits the owner's Admin panels set an account (limits.ts): its people and its computers. Its swaps stay the plan's, or the admin script's. */
export const OWNER_LIMITS = ["maxProfiles", "maxDevices"] as const satisfies readonly (keyof Entitlements)[];
export type OwnerLimit = (typeof OWNER_LIMITS)[number];

/**
 * The captain's plans: OneProfile Pro, monthly, 2 computers; OneProfile Run, charged by the run as
 * each starts (runs.ts), 1 computer; 2 swaps a month each; and any number of people on both (the
 * captain's words: "unlimited profiles is fine for all but testers"). OneProfile Business, by the owner's invitation alone at a price
 * agreed per account (business.ts): no limit on computers, people or swaps, and its computers may
 * each hold a session at once (BUSINESS_PLAN). A `trialHours` left on a PLAN# or ENTITLEMENTS item
 * from the 24-hour trial is never read: the trial is TRIAL_SIGNUPS sign-ups now.
 */
export const PLAN_DEFAULTS: Readonly<Record<PlanId, Readonly<Entitlements>>> = {
  pro: { maxDevices: 2, maxProfiles: null, swapsPer30Days: 2 },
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
 * of TRIAL_PLAN's computers and any number of profiles, for TRIAL_SIGNUPS sign-ups (sign-up and
 * simple sign-up sites alone: prequalifications and quotes need a plan). Each sign-up takes a slot
 * as it starts (POST /trial/signups), one a site and profile, so running a site again takes none.
 */
export const TRIAL_PLAN: PlanId = "pro";

/** The sign-ups a trial has: written on its TRIAL item as it starts, so a trial keeps the number it began with. */
export const TRIAL_SIGNUPS = 30;

/**
 * How long a trial whose last sign-up was taken still lets the account in, so the sign-ups running
 * then (a YOLO run's other lanes, the last one's emailed code) can finish; none can start.
 */
export const TRIAL_FINISH_MINUTES = 60;

/** The plan a tester is given (roles.ts): Pro, never billed, with entitlements of its own (TESTER_ENTITLEMENTS). */
export const TESTER_PLAN: PlanId = "pro";

/** What a tester may use (an account's own ENTITLEMENTS item overrides any of it): Pro's computers and swaps, and 2 people, the one limit on people left. */
export const TESTER_ENTITLEMENTS: Readonly<Entitlements> = { maxDevices: 2, maxProfiles: 2, swapsPer30Days: 2 };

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

/** The entitlements `item` sets: each that is a whole number of 0 or more, or null for no limit (the admin script's `none`), as anything else can't be a limit. */
export function entitlementsIn(item: Record<string, unknown> | null | undefined): Partial<Entitlements> {
  const set: Partial<Entitlements> = {};
  for (const name of ENTITLEMENT_NAMES) {
    const value = item?.[name];
    if (value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)) set[name] = value;
  }
  return set;
}

/** What `plan` allows an account: the code's defaults, then the PLAN# item's values, then the account's own overrides. */
export function entitlementsOf(plan: PlanId, planItem: Record<string, unknown> | null, overrides: Record<string, unknown> | null): Entitlements {
  return { ...PLAN_DEFAULTS[plan], ...entitlementsIn(planItem), ...entitlementsIn(overrides) };
}
