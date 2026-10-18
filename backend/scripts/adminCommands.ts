import { DeleteCommand, GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { accessOf, limitsOf } from "../src/lib/accountCheck.ts";
import { accountKey, type AuditAction, type AuditEntry, auditKey, planKey, type Sender, tableAccounts, userKey } from "../src/lib/accounts.ts";
import { accountStatus, SUBSCRIPTION_STATUSES } from "../src/lib/accountState.ts";
import { isVersion, MINIMUM_TTL_MS, olderThan } from "../src/lib/appVersion.ts";
import { type Backups, deleteBackup } from "../src/lib/backups.ts";
import { timestamp } from "../src/lib/http.ts";
import { ENTITLEMENT_NAMES, type Entitlements, entitlementsOf, isPlan, PLAN_DEFAULTS, PLANS } from "../src/lib/plans.ts";
import { OWNER_GROUP } from "../src/lib/roles.ts";
import { temporaryPassword } from "../src/lib/temporaryPassword.ts";
import { emailOf } from "../src/lib/testers.ts";

/**
 * The administrator's commands on accounts (docs/deployment.md, "Administering accounts"), run
 * from an operator's computer with their own AWS credentials: never by the app, and never by a
 * Lambda function, none of which may make these writes.
 */

export const ENVIRONMENTS = ["dev", "staging", "prod"] as const;

/** How long a temporary password works: the user pool's tempPasswordValidity (infra/lib/auth.ts). */
export const TEMPORARY_PASSWORD_DAYS = 3;
export type EnvironmentName = (typeof ENVIRONMENTS)[number];

export const USAGE = `Usage: npm run admin -- --env <dev|staging|prod> <command> ...

  show <user>                          The account's items, state, access and entitlements
  disable <user> --reason "<why>"      Turns the account off: every route refuses it (403 account_disabled)
  enable <user>                        Turns it back on
  grant <user> [--max-devices N] [--max-profiles N] [--swaps-per-30-days N] --reason "<why>"
                                       Overrides the plan's limits for this account
  grant <user> --clear                 Removes the account's overrides
  plan <pro|run|business> [--max-devices N|none] [--max-profiles N|none] [--swaps-per-30-days N|none]
                                       Shows, or changes, what a plan allows every account on it (none: no limit)
  subscription <user> --status <ACTIVE|PAST_DUE|CANCELLED|EXPIRED> --plan <pro|run|business>
      [--period-end <time>] [--past-due-since <time>] [--cancel-at-period-end]
                                       For tests (dev and staging only): sets the account's subscription
  subscription <user> --delete         For tests: removes it
  owner <user> [--invite]              Makes the account the owner's: unrestricted, never billed (the
                                       user pool's "owners" group). --invite first makes the account
                                       of an email that has none, and shows its temporary password once
  owner <user> --remove                Takes the owner's role back
  temporary-password <user>            Gives an account that never signed in (a tester whose temporary
                                       password ran out or was lost) a new one, and shows it once
  audit [--limit N]                    The latest records of who changed an account's role (20 by default)
  backup <user>                        The account's backup: its versions kept, their size, the newest
  backup <user> --delete               Deletes it, every version, for good: what closing the account does
  min-version                          The oldest app version the environment serves (none: any)
  min-version <x.y.z> [--force]        Refuses every older app (426 update_required): it shows Update
                                       required until updated. Refused where the environment's update
                                       feeds don't offer that version yet, unless --force
  min-version --clear                  Serves every version again

<user> is the account's email or its user id. A <time> is ISO 8601 (2026-11-14T00:00:00Z), now,
or now plus or minus days, hours or minutes: now+30d, now-73h, now+90m. In prod, a change also
needs --yes.`;

/** What the commands work with: the table, the user pool, who is running them, and the time. */
export interface AdminDeps {
  env: EnvironmentName;
  tableName: string;
  table: Sender & { send(command: GetCommand | PutCommand | QueryCommand | UpdateCommand | DeleteCommand): Promise<unknown> };
  /** The account an email or user id names, from the user pool; throws for none (a UsageError). */
  findUser(emailOrId: string): Promise<{ userId: string; email: string | null }>;
  /** The user pool's groups the account is in. */
  groups(userId: string): Promise<string[]>;
  /** Puts the account in the user pool's group `group`, or (`member` false) takes it out. */
  setGroup(userId: string, group: string, member: boolean): Promise<void>;
  /** Makes an account for `email`, its email verified, with `temporaryPassword` (changed at its first sign-in) and no email sent. */
  createUser(email: string, temporaryPassword: string): Promise<{ userId: string; email: string }>;
  /** Gives the account `temporaryPassword`, still to be changed at its first sign-in, if it never signed in; "signed_in" (nothing changed) if it has. */
  setTemporaryPassword(userId: string, temporaryPassword: string): Promise<"set" | "signed_in">;
  /** Who runs the command: their AWS identity's ARN, written with each change. */
  operator(): Promise<string>;
  now(): Date;
  /** The environment's minimum app version (its SSM parameter, backend/src/lib/appVersion.ts): null for none. */
  minimumVersion: {
    get(): Promise<{ version: string; setAt: string | null } | null>;
    set(version: string): Promise<void>;
    clear(): Promise<void>;
  };
  /** The versions the environment's update feeds offer (latest.yml, latest-mac.yml): none published, none. */
  publishedVersions(): Promise<{ feed: string; version: string }[]>;
  /** The accounts' backups, in the environment's backup bucket (its BackupBucketName output). */
  backups(): Promise<Backups>;
}

/** A mistake in how a command was given: its message and the usage are shown. */
export class UsageError extends Error {}

const ENTITLEMENT_FLAGS: Record<(typeof ENTITLEMENT_NAMES)[number], string> = { maxDevices: "max-devices", maxProfiles: "max-profiles", swapsPer30Days: "swaps-per-30-days" };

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
        invite: { type: "boolean" },
        remove: { type: "boolean" },
        limit: { type: "string" },
        clear: { type: "boolean" },
        force: { type: "boolean" },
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
  // A plan's limit may be none (null, no limit); an account's override only a number, as a null one is no override.
  const limits = (none = false): Partial<Entitlements> => {
    const set: Partial<Entitlements> = {};
    for (const name of ENTITLEMENT_NAMES) {
      const given = text(ENTITLEMENT_FLAGS[name]);
      if (given === undefined) continue;
      if (none && given === "none") set[name] = null;
      else if (!/^\d+$/.test(given)) throw new UsageError(`--${ENTITLEMENT_FLAGS[name]} takes a whole number${none ? ", or none" : ""}, not "${given}"`);
      else set[name] = Number(given);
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
      const set = limits(true);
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
            ExpressionAttributeValues: { ...Object.fromEntries(ENTITLEMENT_NAMES.map((name) => [`:${name}`, name in set ? set[name] : PLAN_DEFAULTS[target][name]])), ":by": await deps.operator(), ":at": timestamp(now) },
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
    case "owner": {
      changing();
      let found;
      let made: string | null = null;
      try {
        found = await user();
      } catch (err) {
        // Only on the operator's word: a mistyped address would otherwise be made an account, and the owner's.
        if (!(err instanceof UsageError) || !flags.invite || flags.remove) throw err;
        const email = emailOf(target);
        if (!email) throw new UsageError(`--invite makes an account for an email, and "${String(target)}" isn't one`);
        made = temporaryPassword();
        found = await deps.createUser(email, made);
      }
      const member = !flags.remove;
      await deps.setGroup(found.userId, OWNER_GROUP, member);
      await audit(deps, { at: timestamp(now), actor: await deps.operator(), action: member ? "owner.add" : "owner.remove", target: found.userId });
      // A sign-in keeps its token's groups until the token's hour is up: the next refresh has the change.
      // Shown this once, to the operator alone: it is kept nowhere, and changed at the first sign-in.
      const password = made ? `Made the account. Its temporary password, shown this once: ${made}\nSign in with it in the app, which asks for a new one. It works for ${TEMPORARY_PASSWORD_DAYS} days.\n` : "";
      return `${password}${member ? `Made ${label(found)} the owner's account` : `Took the owner's role from ${label(found)}`}; its sign-ins have it within the hour.\n${await show(deps, found)}`;
    }
    case "temporary-password": {
      changing();
      const found = await user();
      const made = temporaryPassword();
      if ((await deps.setTemporaryPassword(found.userId, made)) === "signed_in") throw new UsageError(`${label(found)} has signed in and chose its own password: it can reset it from the app (Forgot password)`);
      // Shown this once, to the operator alone: it is kept nowhere, and changed at the first sign-in.
      return `Gave ${label(found)} a new temporary password, shown this once: ${made}\nSign in with it in the app, which asks for a new one. It works for ${TEMPORARY_PASSWORD_DAYS} days.`;
    }
    case "audit": {
      const given = text("limit") ?? "20";
      if (!/^\d+$/.test(given) || Number(given) < 1) throw new UsageError(`--limit takes a whole number of 1 or more, not "${given}"`);
      const { Items } = (await table.send(new QueryCommand({ TableName: tableName, KeyConditionExpression: "PK = :audit", ExpressionAttributeValues: { ":audit": "AUDIT" }, ScanIndexForward: false, Limit: Number(given) }))) as { Items?: Record<string, unknown>[] };
      return JSON.stringify((Items ?? []).map(({ PK, SK, ...entry }) => entry), null, 2);
    }
    case "backup": {
      const { userId, email } = await user();
      const who = email ?? userId;
      const backups = await deps.backups();
      if (flags.delete) {
        changing();
        const versions = await deleteBackup(userId, backups);
        return versions ? `Deleted ${who}'s backup in ${env}: ${versions} version${versions === 1 ? "" : "s"}, for good.` : `${who} has no backup in ${env}: nothing to delete.`;
      }
      const versions = await backups.versions(userId);
      if (!versions.length) return `${who} has no backup in ${env}.`;
      const bytes = versions.reduce((n, v) => n + v.size, 0);
      return `${who}'s backup in ${env}: ${versions.length} version${versions.length === 1 ? "" : "s"} kept, ${Math.ceil(bytes / 1024)} KB in all, the newest ${versions[0]!.updatedAt}. Sealed on the computer: it can't be opened here.`;
    }
    case "min-version": {
      const within = `within ${MINIMUM_TTL_MS / 60_000} minute`;
      if (flags.clear) {
        if (target) throw new UsageError("min-version --clear takes no version");
        changing();
        await deps.minimumVersion.clear();
        return `Cleared ${env}'s minimum app version: every version is served again, ${within}.`;
      }
      if (target === undefined) {
        const current = await deps.minimumVersion.get();
        return current ? `${env}'s minimum app version: ${current.version}${current.setAt ? ` (set ${current.setAt})` : ""}` : `${env} has no minimum app version: every version is served.`;
      }
      if (!isVersion(target)) throw new UsageError(`min-version takes a version such as 1.3.0, not "${target}"`);
      changing();
      // A minimum no feed offers would leave every older app with nothing to update to.
      const published = await deps.publishedVersions();
      const behind = published.filter((feed) => olderThan(feed.version, target));
      if (!flags.force && (!published.length || behind.length)) {
        const offered = published.length ? published.map((feed) => `${feed.feed} offers ${feed.version}`).join(", ") : "no update feed is published";
        throw new UsageError(`${env}'s ${offered}: apps refused for a minimum of ${target} would have nothing to update to. Publish ${target} first (npm run release), or add --force`);
      }
      await deps.minimumVersion.set(target);
      return `Set ${env}'s minimum app version to ${target}: older apps are refused (426 update_required) ${within}, and show Update required.`;
    }
    case undefined:
    case "help":
      return USAGE;
    default:
      throw new UsageError(`No command "${command}"`);
  }
}

const label = (user: { userId: string; email: string | null }) => (user.email ? `${user.email} (${user.userId})` : user.userId);

/** Records an administrative action (an AUDIT item, docs/aws-architecture.md), once. */
async function audit(deps: AdminDeps, entry: AuditEntry & { action: AuditAction }): Promise<void> {
  await deps.table.send(new PutCommand({ TableName: deps.tableName, Item: { ...auditKey(entry, randomUUID()), ...entry }, ConditionExpression: "attribute_not_exists(PK)" }));
}
const describe = (set: Partial<Entitlements>) => Object.entries(set).map(([name, value]) => `${name} ${value ?? "none"}`).join(", ");

/** The account's items, its state and access now, its role, and what it may use. */
async function show(deps: AdminDeps, user: { userId: string; email: string | null }): Promise<string> {
  const accounts = tableAccounts(deps.tableName, deps.table);
  const record = await accounts.record(user.userId);
  const groups = await deps.groups(user.userId);
  const status = accountStatus({ ...record, owner: groups.includes(OWNER_GROUP) }, deps.now());
  const plan = status.plan;
  const entitlements = plan || status.role === "owner" ? await limitsOf(status, (named) => accounts.plan(named), record.entitlements) : null;
  const strip = (item: object | null) => (item ? Object.fromEntries(Object.entries(item).filter(([name]) => name !== "PK" && name !== "SK")) : null);
  return JSON.stringify(
    {
      environment: deps.env,
      userId: user.userId,
      email: user.email,
      state: status.state,
      access: accessOf(record, status),
      role: status.role,
      groups,
      plan,
      entitlements,
      items: {
        account: strip(record.account),
        trial: strip(record.trial),
        subscription: strip(record.subscription),
        tester: strip(record.tester),
        business: strip(record.business),
        entitlements: strip(record.entitlements),
        devices: record.devices.map((device) => strip(device)),
        profiles: record.profiles.map((profile) => strip(profile)),
        // The session: which installation holds it (or last held it) and until when, and whom it was taken over from.
        lease: strip(record.lease),
      },
    },
    null,
    2,
  );
}
