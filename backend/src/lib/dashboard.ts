import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { type AccountRecord, emptyRecord, sortInto } from "./accounts.ts";
import { type AccountState, accountStatus, type AccountStatus } from "./accountState.ts";
import { PLAN_PRICES_CENTS, YEARLY_PRICES_CENTS } from "./payments.ts";
import { isPlan, type PlanId } from "./plans.ts";
import { limitsView, type LimitsView } from "./limits.ts";
import type { Log } from "./log.ts";
import type { People, Person } from "./people.ts";
import type { RunItem } from "./runs.ts";
import type { Billed } from "./stripe.ts";

/**
 * The owner's Admin panels' figures (docs/aws-architecture.md, "The Admin dashboard, as built"):
 * every account with its plan, state and computers, how many there are of each, the new ones a
 * day, and what they pay. Worked out from one read of the table (Snapshot) and the user pool's
 * listing (people.ts), each account's state as its own requests have it (accountState.ts): nothing
 * of a profile, which never reaches the backend. Pure but for the table's read.
 */

/** The items an account's state is worked out from, every OneProfile Run run and every trial sign-up: the rest of the table is left out. */
export interface Snapshot {
  records: Map<string, AccountRecord>;
  /** The plans' PLAN# items, where seeded: what an account's limits are over (limits.ts). */
  plans: Map<PlanId, Record<string, unknown>>;
  runs: (RunItem & { userId: string })[];
  /** When each of the trial's sign-ups was taken (POST /trial/signups): nothing of its site or profile, whose codes are the app's. */
  trialSignups: { userId: string; takenAt: string }[];
}

/** The sort keys a snapshot reads: an account's items that decide its state and its limits (its ENTITLEMENTS, and the plans'), and its devices and runs. */
const WHOLE = ["ACCOUNT", "TRIAL", "SUBSCRIPTION", "TESTER", "BUSINESS", "USAGE", "ENTITLEMENTS"];
const PREFIXES = ["DEVICE#", "RUN#", "TRIALSIGNUP#"];

/** `items` (the table's, as a scan reads them) sorted into each account's record and the runs; any other kind left out. */
export function snapshotOf(items: Iterable<Record<string, unknown>>): Snapshot {
  const records = new Map<string, AccountRecord>();
  const plans: Snapshot["plans"] = new Map();
  const runs: Snapshot["runs"] = [];
  const trialSignups: Snapshot["trialSignups"] = [];
  for (const { PK, SK, ...item } of items) {
    const pk = String(PK);
    const sk = String(SK);
    if (pk.startsWith("USER#") && (WHOLE.includes(sk) || sk.startsWith("DEVICE#"))) {
      const userId = pk.slice("USER#".length);
      const record = records.get(userId) ?? emptyRecord();
      records.set(userId, record);
      sortInto(record, sk, item);
    } else if (pk.startsWith("PLAN#") && sk === "ENTITLEMENTS" && isPlan(pk.slice("PLAN#".length))) {
      plans.set(pk.slice("PLAN#".length) as PlanId, item);
    } else if (pk.startsWith("RUNS#") && sk.startsWith("RUN#")) {
      runs.push({ ...(item as unknown as RunItem), userId: pk.slice("RUNS#".length) });
    } else if (pk.startsWith("RUNS#") && sk.startsWith("TRIALSIGNUP#") && typeof item.takenAt === "string") {
      trialSignups.push({ userId: pk.slice("RUNS#".length), takenAt: item.takenAt });
    }
  }
  // An account deleted is no customer: its mark (accountData.ts) stays a day, and nothing else.
  for (const [userId, record] of records) if (record.account?.deletedAt) records.delete(userId);
  return { records, plans, runs, trialSignups };
}

export interface Everything {
  /** The table's accounts and runs (Snapshot), read eventually consistently: a write a moment ago may not be in it. */
  snapshot(): Promise<Snapshot>;
}

/** What the table is sent through: the document client, or a test's stand-in. */
export interface Sender {
  send(command: ScanCommand): Promise<unknown>;
}

/** How many parts the table is read in at once. */
const SEGMENTS = 4;

/** The table `tableName` read whole, in SEGMENTS parts at once, keeping only the items a snapshot reads. */
export function tableEverything(tableName: string, client: Sender = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } })): Everything {
  const names = WHOLE.map((_, i) => `:sk${i}`);
  const filter = `SK IN (${names.join(", ")}) OR ${PREFIXES.map((_, i) => `begins_with(SK, :prefix${i})`).join(" OR ")}`;
  const values = { ...Object.fromEntries(WHOLE.map((sk, i) => [`:sk${i}`, sk])), ...Object.fromEntries(PREFIXES.map((prefix, i) => [`:prefix${i}`, prefix])) };
  return {
    async snapshot() {
      const parts = await Promise.all(
        Array.from({ length: SEGMENTS }, async (_, segment) => {
          const found: Record<string, unknown>[] = [];
          let start: Record<string, unknown> | undefined;
          do {
            const page = (await client.send(
              new ScanCommand({ TableName: tableName, Segment: segment, TotalSegments: SEGMENTS, FilterExpression: filter, ExpressionAttributeValues: values, ...(start ? { ExclusiveStartKey: start } : {}) }),
            )) as { Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> };
            found.push(...(page.Items ?? []));
            start = page.LastEvaluatedKey;
          } while (start);
          return found;
        }),
      );
      return snapshotOf(parts.flat());
    },
  };
}

let fromEnvironment: Everything | undefined;

/** The table the infrastructure names (TABLE_NAME), made at the first call. */
export function everythingFromEnvironment(env: NodeJS.ProcessEnv = process.env): Everything {
  if (fromEnvironment) return fromEnvironment;
  if (!env.TABLE_NAME) throw new Error("TABLE_NAME isn't set: the infrastructure gives it to every function that reads the table");
  fromEnvironment = tableEverything(env.TABLE_NAME);
  return fromEnvironment;
}

/**
 * An account's state as the owner's panels say it: its own (accountState.ts), but NEW for one that
 * signed up and never accepted the terms (nothing started), and INVITED for one invited to
 * OneProfile Business that hasn't subscribed (to its own requests, EXPIRED until it does).
 */
export type CustomerState = AccountState | "NEW" | "INVITED";
export const CUSTOMER_STATES = ["NEW", "TRIAL", "ACTIVE", "PAST_DUE", "CANCELLED", "INVITED", "EXPIRED", "DISABLED", "TESTER", "OWNER"] as const satisfies readonly CustomerState[];

/** What an account is on, as the owner's panels say it: the owner's, a tester's, the trial, a plan, or none (lapsed, or nothing started). */
export const CUSTOMER_PLANS = ["trial", "pro", "run", "business", "tester", "owner", "none"] as const;
export type CustomerPlan = (typeof CUSTOMER_PLANS)[number];

/** An account as the owner's Customers panel lists it (docs/api-contract.md, GET /admin/customers). */
export interface CustomerView {
  userId: string;
  email: string | null;
  /** When it signed up, from the user pool. */
  createdAt: string | null;
  signedIn: boolean;
  state: CustomerState;
  plan: CustomerPlan;
  /** Its computers that hold one of the plan's: ACTIVE ones. */
  computers: number;
  /** When one of its computers was last seen. */
  lastSeenAt: string | null;
  /** Its limits on people and computers (docs/profile-limits.md), and what it has of them. */
  limits: LimitsView;
}

/** How `record`'s account stands at `now`, `owner` where it is in the owner's group (its token's group, people.ts' owners). */
export function standing(record: AccountRecord, owner: boolean, now: Date): { status: AccountStatus; state: CustomerState; plan: CustomerPlan } {
  const status = accountStatus({ ...record, owner }, now);
  const state: CustomerState = !record.account?.termsVersion && status.state === "EXPIRED" && status.access.reason === "no_trial_or_subscription" ? "NEW" : status.access.reason === "business_invited" ? "INVITED" : status.state;
  let plan: CustomerPlan = "none";
  if (status.role === "owner") plan = "owner";
  else if (status.role === "tester") plan = "tester";
  else if (state === "TRIAL") plan = "trial";
  else if (state === "INVITED") plan = "business";
  else if ((state === "ACTIVE" || state === "PAST_DUE" || state === "CANCELLED") && status.plan) plan = status.plan;
  return { status, state, plan };
}

/** Every account in the user pool as the Customers panel lists it, newest first; one the table has and the pool doesn't (deleted from it) too, with no email. */
export function customersOf(snapshot: Snapshot, people: readonly Person[], owners: ReadonlySet<string>, now: Date): CustomerView[] {
  const listed = new Map(people.map((person) => [person.userId, person]));
  for (const userId of snapshot.records.keys()) if (!listed.has(userId)) listed.set(userId, { userId, email: null, createdAt: null, signedIn: false });
  return [...listed.values()]
    .map((person) => {
      const record = snapshot.records.get(person.userId) ?? emptyRecord();
      const { status, state, plan } = standing(record, owners.has(person.userId), now);
      const active = record.devices.filter((device) => device.status === "ACTIVE");
      const seen = record.devices.map((device) => device.lastSeenAt).filter((at): at is string => typeof at === "string").sort();
      const limits = limitsView(record, status, status.plan && status.role !== "tester" ? (snapshot.plans.get(status.plan) ?? null) : null);
      return { userId: person.userId, email: person.email, createdAt: person.createdAt ?? record.account?.createdAt ?? null, signedIn: person.signedIn, state, plan, computers: active.length, lastSeenAt: seen.at(-1) ?? null, limits };
    })
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.userId.localeCompare(b.userId));
}

/** How many days the new accounts are counted for, today's included. */
export const DAYS = 30;

/** The day (UTC) of `at`, as the panels' figures are kept: "2026-10-15". */
export const dayOf = (at: Date | string) => new Date(at).toISOString().slice(0, 10);

/** The DAYS days to `now`, oldest first, each with how many of `times` fall on it. */
export function perDay(times: Iterable<string | null>, now: Date): { day: string; count: number }[] {
  const days = Array.from({ length: DAYS }, (_, i) => dayOf(new Date(now.getTime() - (DAYS - 1 - i) * 86_400_000)));
  const counts = new Map(days.map((day) => [day, 0]));
  for (const time of times) {
    if (!time || Number.isNaN(Date.parse(time))) continue;
    const day = dayOf(time);
    if (counts.has(day)) counts.set(day, counts.get(day)! + 1);
  }
  return days.map((day) => ({ day, count: counts.get(day)! }));
}

/** The run states whose charge stands: paid, and its first site started or about to. */
const CHARGED = new Set(["paid", "begun"]);

/** The panel's figures (docs/api-contract.md, GET /admin/overview). */
export interface Overview {
  accounts: { total: number; byState: Record<CustomerState, number>; byPlan: Record<CustomerPlan, number> };
  /** New accounts a day, the last DAYS days (UTC), from the user pool. */
  newAccounts: { day: string; count: number }[];
  revenue: {
    /** What the paid subscriptions on now bill a month, in US cents: Pro's and Business's. */
    monthlyCents: number;
    pro: { subscriptions: number; monthlyCents: number };
    business: { subscriptions: number; monthlyCents: number };
    /** OneProfile Run's runs charged this calendar month (UTC), and what they came to. */
    run: { month: string; charges: number; chargedCents: number };
    /** Whether the subscriptions' amounts are Stripe's (each one's own price), or the backend's (Pro's price now, a Business invitation's), Stripe unreachable. */
    amountsFrom: "stripe" | "backend";
  };
}

/**
 * The Overview panel's figures at `now`: the accounts by state and by plan, the new ones a day, and
 * what the subscriptions on now bill a month (`amounts`: Stripe's monthly amount by subscription id,
 * null where Stripe couldn't be asked), with Run's charges this month from the backend's own records.
 */
export function overviewOf(snapshot: Snapshot, people: readonly Person[], owners: ReadonlySet<string>, amounts: ReadonlyMap<string, number> | null, now: Date): Overview {
  const customers = customersOf(snapshot, people, owners, now);
  const byState = Object.fromEntries(CUSTOMER_STATES.map((state) => [state, 0])) as Record<CustomerState, number>;
  const byPlan = Object.fromEntries(CUSTOMER_PLANS.map((plan) => [plan, 0])) as Record<CustomerPlan, number>;
  for (const customer of customers) {
    byState[customer.state]++;
    byPlan[customer.plan]++;
  }
  const pro = { subscriptions: 0, monthlyCents: 0 };
  const business = { subscriptions: 0, monthlyCents: 0 };
  for (const customer of customers) {
    if (customer.state !== "ACTIVE" || (customer.plan !== "pro" && customer.plan !== "business")) continue;
    const record = snapshot.records.get(customer.userId)!;
    const id = record.subscription?.providerSubscriptionId;
    // Where Stripe couldn't say: the plan's price a month, a yearly Pro's twelfth.
    const own = customer.plan === "pro" ? (record.subscription?.interval === "year" ? Math.round(YEARLY_PRICES_CENTS.pro / 12) : PLAN_PRICES_CENTS.pro) : (record.business?.priceCents ?? 0);
    const cents = amounts && id ? (amounts.get(id) ?? own) : own;
    const into = customer.plan === "pro" ? pro : business;
    into.subscriptions++;
    into.monthlyCents += cents;
  }
  const month = now.toISOString().slice(0, 7);
  const charged = snapshot.runs.filter((run) => CHARGED.has(run.state) && typeof run.paidAt === "string" && run.paidAt.startsWith(month));
  return {
    accounts: { total: customers.length, byState, byPlan },
    newAccounts: perDay(
      customers.map((customer) => customer.createdAt),
      now,
    ),
    revenue: {
      monthlyCents: pro.monthlyCents + business.monthlyCents,
      pro,
      business,
      run: { month, charges: charged.length, chargedCents: charged.reduce((sum, run) => sum + (run.amountCents ?? 0), 0) },
      amountsFrom: amounts ? "stripe" : "backend",
    },
  };
}

/** What the owner's dashboard routes are given: the clock, the table, the user pool's accounts, Stripe's subscriptions and the log. Tests give their own. */
export interface DashboardOptions {
  now?: () => Date;
  everything?: () => Everything;
  people?: () => People;
  billed?: () => Billed;
  log?: Log;
}

/** The Runs panel's figures (docs/api-contract.md, GET /admin/runs): what the backend records of runs, the last DAYS days (UTC). */
export interface RunsFigures {
  /**
   * Each day, oldest first: OneProfile Run's runs started (each asked of POST /runs, its retries,
   * free within 24 hours of a charged run, apart), and charged (their charge standing: paid or
   * begun, by when it was paid); and the trial's sign-ups taken.
   */
  days: { day: string; runStarted: number; runRetries: number; runCharged: number; trialSignups: number }[];
  /** The same over the DAYS days, with what the charges came to and how the rest ended. */
  totals: { runStarted: number; runRetries: number; runCharged: number; chargedCents: number; refunded: number; declined: number; trialSignups: number };
}

/**
 * The Runs panel's figures at `now`, from the backend's own records alone: Run's runs (their RUN#
 * records) and the trial's sign-ups (their TRIALSIGNUP# items). No other plan's runs are recorded
 * (POST /runs writes nothing for them), and no site's outcome ever reaches the backend: those stay
 * on the customer's computer.
 */
export function runsOf(snapshot: Snapshot, now: Date): RunsFigures {
  const days = perDay([], now).map(({ day }) => ({ day, runStarted: 0, runRetries: 0, runCharged: 0, trialSignups: 0 }));
  const byDay = new Map(days.map((day) => [day.day, day]));
  const on = (time: unknown) => (typeof time === "string" && !Number.isNaN(Date.parse(time)) ? byDay.get(dayOf(time)) : undefined);
  const totals = { runStarted: 0, runRetries: 0, runCharged: 0, chargedCents: 0, refunded: 0, declined: 0, trialSignups: 0 };
  for (const run of snapshot.runs) {
    const started = on(run.startedAt);
    if (started) {
      if (run.state === "retry") {
        started.runRetries++;
        totals.runRetries++;
      } else {
        started.runStarted++;
        totals.runStarted++;
        if (run.state === "refunded" || run.state === "refunding") totals.refunded++;
        if (run.state === "declined") totals.declined++;
      }
    }
    const paid = CHARGED.has(run.state) ? on(run.paidAt) : undefined;
    if (paid) {
      paid.runCharged++;
      totals.runCharged++;
      totals.chargedCents += run.amountCents ?? 0;
    }
  }
  for (const signup of snapshot.trialSignups) {
    const taken = on(signup.takenAt);
    if (!taken) continue;
    taken.trialSignups++;
    totals.trialSignups++;
  }
  return { days, totals };
}
