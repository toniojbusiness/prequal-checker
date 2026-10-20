import { AdminCreateUserCommand, AdminGetUserCommand, CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type CheckOptions, checkedAccount } from "./accountCheck.ts";
import type { Accounts, TesterGrant } from "./accounts.ts";
import { json, type Response } from "./http.ts";
import type { LimitsView } from "./limits.ts";
import { log as defaultLog, type Log } from "./log.ts";
import { grantState, type GrantState } from "./roles.ts";
import { temporaryPassword } from "./temporaryPassword.ts";

/**
 * The owner's testers (docs/api-contract.md, the /admin/testers routes; roles.ts): the owner check
 * every one of them makes, the user pool's side of an invite, and a tester as the owner's list
 * shows it.
 */

/** The user pool, as the tester routes ask it (USER_POOL_ID), with the calls their functions are granted alone. */
export interface Directory {
  /**
   * An account for `email`, made now with a temporary password (temporaryPassword.ts) and no email
   * sent, the password answered for the owner to hand on, once: it is kept nowhere. Or the one there
   * already, left as it is, and whether it has signed in: no function may set a password, so a new
   * temporary one for an account never signed in is the operator's to make (the admin script's
   * `temporary-password`).
   */
  invite(email: string): Promise<{ userId: string; created: boolean; temporaryPassword: string | null; signedIn: boolean }>;
  /** The account's email and whether it has signed in (chosen its own password); null for one not in the user pool. */
  describe(userId: string): Promise<{ email: string | null; signedIn: boolean } | null>;
}

/** What the user pool is sent through: Cognito's client, or a test's stand-in. */
export interface DirectorySender {
  send(command: AdminCreateUserCommand | AdminGetUserCommand): Promise<unknown>;
}

interface CognitoUser {
  Username?: string;
  UserStatus?: string;
  Attributes?: { Name?: string; Value?: string }[];
  UserAttributes?: { Name?: string; Value?: string }[];
}

let fromEnvironment: Directory | undefined;

/** The user pool the infrastructure names (USER_POOL_ID), made at the first call. */
export function directoryFromEnvironment(env: NodeJS.ProcessEnv = process.env, client?: DirectorySender): Directory {
  if (fromEnvironment && !client) return fromEnvironment;
  let cognito: DirectorySender | undefined = client;
  const pool = () => {
    if (!env.USER_POOL_ID) throw new Error("USER_POOL_ID isn't set: the infrastructure gives it to the functions that ask the user pool");
    cognito ??= new CognitoIdentityProviderClient({});
    return { id: env.USER_POOL_ID, cognito };
  };
  const subOf = (user: CognitoUser | undefined) => [...(user?.Attributes ?? []), ...(user?.UserAttributes ?? [])].find((attribute) => attribute.Name === "sub")?.Value ?? user?.Username;
  const directory: Directory = {
    async invite(email) {
      const { id, cognito } = pool();
      const password = temporaryPassword();
      try {
        // No email (SUPPRESS): the owner hands the password on. Its email verified, as the owner
        // vouches for it, so a forgotten password can be reset to it.
        const made = (await cognito.send(
          new AdminCreateUserCommand({ UserPoolId: id, Username: email, UserAttributes: [{ Name: "email", Value: email }, { Name: "email_verified", Value: "true" }], TemporaryPassword: password, MessageAction: "SUPPRESS" }),
        )) as { User?: CognitoUser };
        const userId = subOf(made.User);
        if (!userId) throw new Error("The user pool answered no id for the account it made");
        return { userId, created: true, temporaryPassword: password, signedIn: false };
      } catch (err) {
        if ((err as { name?: string }).name !== "UsernameExistsException") throw err;
      }
      const found = (await cognito.send(new AdminGetUserCommand({ UserPoolId: id, Username: email }))) as CognitoUser;
      const userId = subOf(found);
      if (!userId) throw new Error("The user pool answered no id for the account");
      return { userId, created: false, temporaryPassword: null, signedIn: found.UserStatus !== "FORCE_CHANGE_PASSWORD" };
    },
    async describe(userId) {
      const { id, cognito } = pool();
      try {
        const found = (await cognito.send(new AdminGetUserCommand({ UserPoolId: id, Username: userId }))) as CognitoUser;
        return { email: found.UserAttributes?.find((attribute) => attribute.Name === "email")?.Value ?? null, signedIn: found.UserStatus !== "FORCE_CHANGE_PASSWORD" };
      } catch (err) {
        if ((err as { name?: string }).name === "UserNotFoundException") return null;
        throw err;
      }
    },
  };
  if (!client) fromEnvironment = directory;
  return directory;
}

/** What the tester routes are given: the clock, the user pool and the log. Tests give their own. */
export interface TesterRouteOptions {
  now?: () => Date;
  directory?: Directory;
  log?: Log;
}

export function testerDeps(options: TesterRouteOptions) {
  return {
    now: options.now ?? (() => new Date()),
    directory: options.directory ?? { invite: (email) => directoryFromEnvironment().invite(email), describe: (userId) => directoryFromEnvironment().describe(userId) },
    log: options.log ?? defaultLog,
  } satisfies Required<TesterRouteOptions>;
}

/**
 * A route only the owner may use: the account checks first, as for any route that does something
 * (the terms, the account's state, and an active device, so a password alone is never enough), then
 * 403 owner_required for any account but the owner's, decided by the caller's token alone (roles.ts).
 */
export function ownerRoute<E extends APIGatewayProxyEventV2WithJWTAuthorizer>(accounts: () => Accounts, work: Parameters<typeof checkedAccount<E>>[1], options: CheckOptions & { log?: Log } = {}) {
  const log = options.log ?? defaultLog;
  return checkedAccount<E>(
    accounts,
    (request) => {
      if (request.caller.owner && request.status.role === "owner") return work(request);
      log.warn("owner route refused", { route: request.event.requestContext.routeKey });
      return json(403, { error: "owner_required", message: "Only the owner's account may do this" });
    },
    options,
  );
}

/** An email as the routes take one: trimmed and in lower case (sign-in isn't case-sensitive), of a plain shape and length; null otherwise. */
export function emailOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@"<>()[\],;:\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email) ? email : null;
}

/** A tester as the API answers it (docs/api-contract.md, GET /admin/testers). */
export interface TesterView {
  userId: string;
  /** From the user pool; null for an account no longer in it. */
  email: string | null;
  state: GrantState;
  /** Whether the tester has signed in (chosen a password of their own), or their temporary password is still unused. */
  signedIn: boolean;
  grantedAt: string;
  endsAt: string | null;
  cancelledAt: string | null;
  /** Its limits on people and computers (docs/profile-limits.md), and what it has of them. */
  limits: LimitsView;
}

export function testerView(grant: TesterGrant, user: { email: string | null; signedIn: boolean } | null, now: Date, limits: LimitsView): TesterView {
  return {
    userId: grant.userId,
    email: user?.email ?? null,
    state: grantState(grant, now),
    signedIn: user?.signedIn ?? false,
    grantedAt: grant.grantedAt,
    endsAt: grant.endsAt ?? null,
    cancelledAt: grant.cancelledAt ?? null,
    limits,
  };
}

/** The 404 for a user id that is no tester of the owner's. */
export function noTester(): Response {
  return json(404, { error: "tester_not_found" });
}
