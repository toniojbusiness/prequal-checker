import { DeleteCommand, GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { parseArgs } from "node:util";
import { accessOf } from "../src/lib/accountCheck.ts";
import { accountKey, planKey, type Sender, tableAccounts, userKey } from "../src/lib/accounts.ts";
import { accountStatus, SUBSCRIPTION_STATUSES } from "../src/lib/accountState.ts";
import { timestamp } from "../src/lib/http.ts";
import { ENTITLEMENT_NAMES, type Entitlements, entitlementsOf, isPlan, PLAN_DEFAULTS, PLANS, type PlanId } from "../src/lib/plans.ts";

/**
 * The administrator's commands on accounts (docs/deployment.md, "Administering accounts"), run
 * from an operator's computer with their own AWS credentials: never by the app, and never by a
 * Lambda function, none of which may make these writes.
 */

export const ENVIRONMENTS = ["dev", "staging", "prod"] as const;
export type EnvironmentName = (typeof ENVIRONMENTS)[number];

export const USAGE = `Usage: npm run admin -- --env <dev|staging|prod> <command> ...

  show <user>                          The account's items, state, access and entitlements
  disable <user> --reason "<why>"      Turns the account off: every route refuses it (403 account_disabled)
  enable <user>                        Turns it back on
  grant <user> [--max-devices N] [--max-profiles N] [--swaps-per-30-days N] [--trial-hours N] --reason "<why>"
                                       Overrides the plan's limits for this account
  grant <user> --clear                 Removes the account's overrides
  plan <starter|pro> [--max-devices N] [--max-profiles N] [--swaps-per-30-days N] [--trial-hours N]
                                       Shows, or changes, what a plan allows every account on it
  subscription <user> --status <ACTIVE|PAST_DUE|CANCELLED|EXPIRED> --plan <starter|pro>
      [--period-end <time>] [--past-due-since <time>] [--cancel-at-period-end]
                                       For tests (dev and staging only): sets the account's subscription
  subscription <user> --delete         For tests: removes it

<user> is the account's email or its user id. A <time> is ISO 8601 (2026-11-14T00:00:00Z), now,
or now plus or minus days, hours or minutes: now+30d, now-73h, now+90m. In prod, a change also
needs --yes.`;

/** What the commands work with: the table, the user pool, who is running them, and the time. */
export interface AdminDeps {
  env: EnvironmentName;
  tableName: string;
  table: Sender & { send(command: GetCommand | PutCommand | QueryCommand | UpdateCommand | DeleteCommand): Promise<unknown> };
  /** The account an email or user id names, from the user pool; throws for none. */
  findUser(emailOrId: string): Promise<{ userId: string; email: string | null }>;
  /** Who runs the command: their AWS identity's ARN, written with each change. */
  operator(): Promise<string>;
  now(): Date;
}

/** A mistake in how a command was given: its message and the usage are shown. */
export class UsageError extends Error {}

const ENTITLEMENT_FLAGS: Record<(typeof ENTITLEMENT_NAMES)[number], string> = { maxDevices: "max-devices", maxProfiles: "max-profiles", swapsPer30Days: "swaps-per-30-days", trialHours: "trial-hours" };

/** `value` as a time: ISO 8601, now, or now plus or minus days, hours or minutes (now-73h). */
export function timeOf(value: string, now: Date): string {
  if (value === "now") return timestamp(now);
  const span = /^now([+-])(\d+)([dhm])$/.exec(value);
  if (span) {
    const unit = { d: 86_400_000, h: 3_600_000, m: 60_000 }[span[3] as "d" | "h" | "m"];
    return timestamp(new Date(now.getTime() + (span[1] === "-" ? -1 : 1) * Number(span[2]) * unit));
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/.test(value) || Number.isNaN(Date.parse(value))) throw new UsageError(`"${value}" isn't a time: give ISO 8601 in UTC (2026-11-14T00:00:00Z), now, or now and a span, such as now+30d or now-73h`);
  return timestamp(new Date(value));
}

/** Runs the command `argv` names: what it shows, or what it changed and the account's state after. */
export async function adminCommand(argv: string[], deps: AdminDeps): Promise<string> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        env: { type: "string" },
        reason: { type: "string" },
        status: { type: "string" },
        plan: { type: "string" },
        "period-end": { type: "string" },
        "past-due-since": { type: "string" },
        "cancel-at-period-end": { type: "boolean" },
        delete: { type: "boolean" },
        clear: { type: "boolean" },
        yes: { type: "boolean" },
        ...Object.fromEntries(Object.values(ENTITLEMENT_FLAGS).map((flag) => [flag, { type: "string" as const }])),
      },
    });
  } catch (err) {
    throw new UsageError((err as Error).message);
  }
  const { values, positionals } = parsed;
  const [command, target, ...extra] = positionals;
  if (extra.length) throw new UsageError(`Unexpected ${extra.join(" ")}`);
  const flags = values as Record<string, string | boolean | undefined>;
  const text = (name: string) => (typeof flags[name] === "string" ? (flags[name] as string) : undefined);
  const limits = (): Partial<Entitlements> => {
    const set: Partial<Entitlements> = {};
    for (const name of ENTITLEMENT_NAMES) {
      const given = text(ENTITLEMENT_FLAGS[name]);
      if (given === undefined) continue;
      if (!/^\d+$/.test(given)) throw new UsageError(`--${ENTITLEMENT_FLAGS[name]} takes a whole number, not "${given}"`);
      set[name] = Number(given);
    }
    return set;
  };
  const { table, tableName, env } = deps;
  const now = deps.now();
  const changing = () => {
    if (env === "prod" && !flags.yes) throw new UsageError("This changes a prod account: add --yes once you are sure");
  };
  const user = async () => {
    if (!target) throw new UsageError(`${command} needs the account's email or user id`);
    return deps.findUser(target);
  };

  switch (command) {
    case "show": {
      return show(deps, await user());
    }
    case "disable": {
      const reason = text("reason");
      if (!reason) throw new UsageError('disable needs --reason "<why>", kept on the account');
      changing();
      const found = await user();
      await table.send(
        new UpdateCommand({
          TableName: tableName,
          Key: accountKey(found.userId),
          UpdateExpression: "SET disabledAt = :at, disabledReason = :reason, disabledBy = :by, createdAt = if_not_exists(createdAt, :at) ADD #version :one",
          ExpressionAttributeNames: { "#version": "version" },
          ExpressionAttributeValues: { ":at": timestamp(now), ":reason": reason, ":by": await deps.operator(), ":one": 1 },
        }),
      );
      return `Disabled ${label(found)}.\n${await show(deps, found)}`;
    }
    case "enable": {
      changing();
      const found = await user();
      await table.send(
        new UpdateCommand({
          TableName: tableName,
          Key: accountKey(found.userId),
          UpdateExpression: "REMOVE disabledAt, disabledReason, disabledBy SET enabledAt = :at, enabledBy = :by ADD #version :one",
          ConditionExpression: "attribute_exists(PK)",
          ExpressionAttributeNames: { "#version": "version" },
          ExpressionAttributeValues: { ":at": timestamp(now), ":by": await deps.operator(), ":one": 1 },
        }),
      );
      return `Enabled ${label(found)}.\n${await show(deps, found)}`;
    }
    case "grant": {
      changing();
      if (flags.clear) {
        const found = await user();
        await table.send(new DeleteCommand({ TableName: tableName, Key: { PK: userKey(found.userId), SK: "ENTITLEMENTS" } }));
        return `Removed ${label(found)}'s overrides.\n${await show(deps, found)}`;
      }
      const set = limits();
      if (!Object.keys(set).length) throw new UsageError(`grant needs at least one of ${Object.values(ENTITLEMENT_FLAGS).map((flag) => `--${flag}`).join(", ")}, or --clear`);
      const reason = text("reason");
      if (!reason) throw new UsageError('grant needs --reason "<why>", kept with the override');
      const found = await user();
      const fields = { ...set, grantedBy: await deps.operator(), grantedAt: timestamp(now), reason };
      await table.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: userKey(found.userId), SK: "ENTITLEMENTS" },
          UpdateExpression: `SET ${Object.keys(fields).map((name) => `#${name} = :${name}`).join(", ")}`,
          ExpressionAttributeNames: Object.fromEntries(Object.keys(fields).map((name) => [`#${name}`, name])),
          ExpressionAttributeValues: Object.fromEntries(Object.entries(fields).map(([name, value]) => [`:${name}`, value])),
        }),
      );
      return `Granted ${label(found)} ${describe(set)}.\n${await show(deps, found)}`;
    }
    case "plan": {
      if (!isPlan(target)) throw new UsageError(`plan takes ${PLANS.join(" or ")}, not "${String(target)}"`);
      const set = limits();
      if (Object.keys(set).length) {
        changing();
        // The values given; the others as they are, or the code's defaults for an item not seeded yet.
        const names = ENTITLEMENT_NAMES.filter((name) => !(name in set));
        await table.send(
          new UpdateCommand({
            TableName: tableName,
            Key: planKey(target),
            UpdateExpression: `SET ${[...Object.keys(set).map((name) => `#${name} = :${name}`), ...names.map((name) => `#${name} = if_not_exists(#${name}, :${name})`), "updatedBy = :by", "updatedAt = :at"].join(", ")}`,
            ExpressionAttributeNames: Object.fromEntries(ENTITLEMENT_NAMES.map((name) => [`#${name}`, name])),
            ExpressionAttributeValues: { ...Object.fromEntries(ENTITLEMENT_NAMES.map((name) => [`:${name}`, set[name] ?? PLAN_DEFAULTS[target][name]])), ":by": await deps.operator(), ":at": timestamp(now) },
          }),
        );
      }
      const item = await tableAccounts(tableName, table).plan(target);
      return `${Object.keys(set).length ? `Changed ${target}: ${describe(set)}.\n` : ""}${target}: ${JSON.stringify(entitlementsOf(target, item, null))}`;
    }
    case "subscription": {
      // Stripe's webhook will be the only writer of payment status (Phase 8); this is for tests.
      if (env === "prod") throw new UsageError("prod's subscriptions are written by the payment provider's webhook alone; set one in dev or staging");
      const found = await user();
      if (flags.delete) {
        await table.send(new DeleteCommand({ TableName: tableName, Key: { PK: userKey(found.userId), SK: "SUBSCRIPTION" } }));
        return `Removed ${label(found)}'s subscription.\n${await show(deps, found)}`;
      }
      const status = text("status");
      if (!(SUBSCRIPTION_STATUSES as readonly (string | undefined)[]).includes(status)) throw new UsageError(`--status takes one of ${SUBSCRIPTION_STATUSES.join(", ")}`);
      const plan = text("plan");
      if (!isPlan(plan)) throw new UsageError(`--plan takes ${PLANS.join(" or ")}`);
      const periodEnd = text("period-end");
      if (status === "CANCELLED" && !periodEnd) throw new UsageError("A CANCELLED subscription needs --period-end: its access runs until then");
      const pastDueSince = text("past-due-since") ?? (status === "PAST_DUE" ? "now" : undefined);
      const item = {
        PK: userKey(found.userId),
        SK: "SUBSCRIPTION",
        provider: "admin",
        status,
        plan,
        currentPeriodEnd: timeOf(periodEnd ?? "now+30d", now),
        cancelAtPeriodEnd: flags["cancel-at-period-end"] === true || status === "CANCELLED",
        ...(pastDueSince ? { pastDueSince: timeOf(pastDueSince, now) } : {}),
        lastEventAt: timestamp(now),
        setBy: await deps.operator(),
      };
      await table.send(new PutCommand({ TableName: tableName, Item: item }));
      return `Set ${label(found)}'s subscription: ${status} ${plan}.\n${await show(deps, found)}`;
    }
    case undefined:
    case "help":
      return USAGE;
    default:
      throw new UsageError(`No command "${command}"`);
  }
}

const label = (user: { userId: string; email: string | null }) => (user.email ? `${user.email} (${user.userId})` : user.userId);
const describe = (set: Partial<Entitlements>) => Object.entries(set).map(([name, value]) => `${name} ${value}`).join(", ");

/** The account's items, its state and access now, and what its plan allows it. */
async function show(deps: AdminDeps, user: { userId: string; email: string | null }): Promise<string> {
  const accounts = tableAccounts(deps.tableName, deps.table);
  const record = await accounts.record(user.userId);
  const status = accountStatus(record, deps.now());
  const plan: PlanId | null = status.plan;
  const entitlements = plan ? entitlementsOf(plan, await accounts.plan(plan), record.entitlements) : null;
  const strip = (item: object | null) => (item ? Object.fromEntries(Object.entries(item).filter(([name]) => name !== "PK" && name !== "SK")) : null);
  return JSON.stringify(
    {
      environment: deps.env,
      userId: user.userId,
      email: user.email,
      state: status.state,
      access: accessOf(record, status),
      plan,
      entitlements,
      items: {
        account: strip(record.account),
        trial: strip(record.trial),
        subscription: strip(record.subscription),
        entitlements: strip(record.entitlements),
        devices: record.devices.map((device) => strip(device)),
        // A code's hash says nothing, but is the code's: only that one is waiting, and until when.
        codes: record.codes.map(({ installationId, attempts, sentAt, expiresAt }) => ({ installationId, attempts, sentAt, expiresAt })),
        profiles: record.profiles.map((profile) => strip(profile)),
      },
    },
    null,
    2,
  );
}
