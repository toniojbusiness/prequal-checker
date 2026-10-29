import { AdminGetUserCommand, CognitoIdentityProviderClient, UpdateUserAttributesCommand, VerifyUserAttributeCommand } from "@aws-sdk/client-cognito-identity-provider";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { RECENT_SIGN_IN_MINUTES, signedInRecently } from "./accountData.ts";
import type { Accounts } from "./accounts.ts";
import { signedIn, signedOutRefusal } from "./caller.ts";
import { removed, standingOf } from "./devices.ts";
import { type Dns, emailProblem, type EmailProblem, systemDns } from "./emailCheck.ts";
import { json, jsonBody, type Response, route } from "./http.ts";
import { log as defaultLog, type Log } from "./log.ts";
import type { PaymentProvider } from "./payments.ts";
import { stripeFromEnvironment } from "./stripe.ts";
import { emailOf } from "./testers.ts";

/**
 * The account's email changed by its owner (docs/api-contract.md, POST /account/email): the
 * address they sign in with, which Cognito's user pool keeps as the email alias of their user
 * (infra/lib/auth.ts). A change takes effect only once the code Cognito emails to the new address
 * is entered (the pool's keepOriginal): until then the old address signs in as before, and a change
 * given up is simply never confirmed. The old address is sent nothing.
 *
 * Cognito's own calls for it take the user's access token, not the backend's credentials, so this
 * makes them with the caller's (its Authorization header, which the API's authorizer checked).
 * Asked through the backend, not by the app itself, for what Cognito doesn't check: that the
 * password was proved just now, and that no other account has the address (Cognito would email
 * its owner a code, and refuse it only once entered).
 */

/** What the routes ask of the user pool (USER_POOL_ID): AdminGetUser granted, and the user's own calls made with their token. */
export interface EmailChanges {
  /** The user name (its id) of the account whose email is `email`; null where none's is. */
  ownerOf(email: string): Promise<string | null>;
  /** The user's email, where Cognito has it verified; null otherwise. */
  verifiedEmail(username: string): Promise<string | null>;
  /** Sets the user's email to `email`, pending its code, which Cognito emails there: where to, as it masks it ("w***@e***"). */
  start(accessToken: string, email: string): Promise<string | null>;
  /** The code emailed for the pending email, entered: the email is the account's from now on. */
  confirm(accessToken: string, code: string): Promise<void>;
}

/** A user pool's refusal, by Cognito's exception name: what the route answers for it. */
const REFUSALS: Record<string, [number, string, string]> = {
  AliasExistsException: [409, "email_taken", "Another account has this email"],
  CodeMismatchException: [400, "code_mismatch", "That code isn't the one emailed"],
  ExpiredCodeException: [400, "code_expired", "That code has expired: send a new one"],
  LimitExceededException: [429, "too_many_attempts", "Too many tries: wait a few minutes"],
  TooManyRequestsException: [429, "too_many_attempts", "Too many tries: wait a few minutes"],
  TooManyFailedAttemptsException: [429, "too_many_attempts", "Too many tries: wait a few minutes"],
  CodeDeliveryFailureException: [502, "code_not_sent", "The code couldn't be emailed: try again in a few minutes"],
  InvalidParameterException: [400, "email_syntax", "That isn't a valid email address"],
};

/** What each problem with a new address answers (emailCheck.ts): its domain unchecked is worth asking again soon. */
const PROBLEMS: Record<EmailProblem, [number, string]> = {
  email_syntax: [400, "That isn't a valid email address"],
  email_no_domain: [400, "That email's domain doesn't exist"],
  email_no_mail: [400, "That email's domain doesn't take email"],
  email_unchecked: [503, "That email's domain couldn't be checked just now: try again in a minute"],
};

/** What the user pool is sent through: Cognito's client, or a test's stand-in. */
export interface EmailChangeSender {
  send(command: AdminGetUserCommand | UpdateUserAttributesCommand | VerifyUserAttributeCommand): Promise<unknown>;
}

/** The user pool the infrastructure names (USER_POOL_ID), made at the first call. */
export function emailChangesFromEnvironment(env: NodeJS.ProcessEnv = process.env, client?: EmailChangeSender): EmailChanges {
  let cognito: EmailChangeSender | undefined = client;
  const send = (command: AdminGetUserCommand | UpdateUserAttributesCommand | VerifyUserAttributeCommand) => {
    cognito ??= new CognitoIdentityProviderClient({});
    return cognito.send(command);
  };
  const pool = () => {
    if (!env.USER_POOL_ID) throw new Error("USER_POOL_ID isn't set: the infrastructure gives it to the functions that ask the user pool");
    return env.USER_POOL_ID;
  };
  const user = async (username: string) => {
    try {
      return (await send(new AdminGetUserCommand({ UserPoolId: pool(), Username: username }))) as { Username?: string; UserAttributes?: { Name?: string; Value?: string }[] };
    } catch (err) {
      if ((err as { name?: string }).name === "UserNotFoundException") return null;
      throw err;
    }
  };
  return {
    // The email is the pool's sign-in alias, so the user is found by it: only by a verified one, as every account's is.
    async ownerOf(email) {
      return (await user(email))?.Username ?? null;
    },
    async verifiedEmail(username) {
      const attribute = (found: Awaited<ReturnType<typeof user>>, name: string) => found?.UserAttributes?.find((a) => a.Name === name)?.Value;
      const found = await user(username);
      return attribute(found, "email_verified") === "true" ? (attribute(found, "email") ?? null) : null;
    },
    async start(accessToken, email) {
      const answer = (await send(new UpdateUserAttributesCommand({ AccessToken: accessToken, UserAttributes: [{ Name: "email", Value: email }] }))) as { CodeDeliveryDetailsList?: { Destination?: string }[] };
      return answer.CodeDeliveryDetailsList?.[0]?.Destination ?? null;
    },
    async confirm(accessToken, code) {
      await send(new VerifyUserAttributeCommand({ AccessToken: accessToken, AttributeName: "email", Code: code }));
    },
  };
}

export interface AccountEmailOptions {
  /** The server's clock. */
  now?: () => Date;
  changes?: () => EmailChanges;
  /** The payment provider, whose customer's email follows the account's. */
  provider?: () => Pick<PaymentProvider, "updateCustomerEmail">;
  /** DNS, which a new address's domain is checked with (emailCheck.ts). */
  dns?: () => Dns;
  log?: Log;
}

/** The access token the request came with, which the API's authorizer checked: its Authorization header's, "Bearer " or not. */
function tokenOf(event: APIGatewayProxyEventV2WithJWTAuthorizer): string | null {
  const header = event.headers?.authorization ?? event.headers?.Authorization;
  return header ? header.replace(/^Bearer\s+/i, "").trim() || null : null;
}

/** A Cognito refusal in the route's words, or null for one it has none for (thrown on, a 500). */
function refusalOf(err: unknown): Response | null {
  const known = REFUSALS[(err as { name?: string }).name ?? ""];
  return known ? json(known[0], { error: known[1], message: known[2] }) : null;
}

/**
 * POST /account/email (docs/api-contract.md), behind the API's Cognito JWT authorizer:
 *
 * - `{"email": "<the new address>"}`, with a sign-in that proved the password within
 *   RECENT_SIGN_IN_MINUTES (the app signs in again for it): the address checked as a new account's
 *   is (emailCheck.ts), and refused where it is the account's already or another account's; then
 *   Cognito sets it pending and emails its code there (`sentTo`, as Cognito masks it). Asked again,
 *   a new code is emailed, and the one before no longer works.
 * - `{"code": "<the 6 digits>"}`: the code entered, and the address the account's from then on
 *   (`email`); then its Stripe customer's, if it has one (`billing`).
 * - `{}`: the Stripe customer's email set to the account's again, where its change answered
 *   `billing` "pending" (Stripe didn't answer then).
 */
export function accountEmailHandler(accounts: () => Accounts, options: AccountEmailOptions = {}) {
  const now = options.now ?? (() => new Date());
  const changes = options.changes ?? (() => emailChangesFromEnvironment());
  const provider = options.provider ?? (() => stripeFromEnvironment());
  const dns = options.dns ?? systemDns;
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ event, caller }) => {
      const record = await accounts().record(caller.userId);
      const refused = signedOutRefusal(record.account, caller);
      if (refused) return refused;
      if (standingOf(record, caller) === "REMOVED") return removed();
      const body = jsonBody(event) ?? {};
      const token = tokenOf(event);
      if (!token) return json(401, { error: "access_token_required" });

      /** The Stripe customer's email set to the account's: "none" with no customer, "pending" where Stripe didn't answer (asked again with {}). */
      const billing = async (email: string): Promise<"updated" | "none" | "pending"> => {
        const customerId = record.account?.providerCustomerId;
        if (!customerId) return "none";
        try {
          await provider().updateCustomerEmail(customerId, email);
          return "updated";
        } catch (err) {
          log.error("payment customer email not updated", { error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
          return "pending";
        }
      };

      if (body.email !== undefined) {
        if (!signedInRecently(caller, now())) return json(403, { error: "recent_sign_in_required", maxAgeMinutes: RECENT_SIGN_IN_MINUTES, message: "Sign in again with the account's password to change its email" });
        const email = emailOf(body.email);
        if (!email) return json(400, { error: "email_syntax", message: PROBLEMS.email_syntax[1] });
        const problem = await emailProblem(email, dns());
        if (problem) {
          log.info("email change refused", { reason: problem });
          return json(PROBLEMS[problem][0], { error: problem, message: PROBLEMS[problem][1] });
        }
        const owner = await changes().ownerOf(email);
        if (owner === caller.username) return json(409, { error: "email_unchanged", message: "That's the account's email already" });
        if (owner) {
          log.info("email change refused", { reason: "email_taken" });
          return json(409, { error: "email_taken", message: "Another account has this email" });
        }
        let sentTo: string | null;
        try {
          sentTo = await changes().start(token, email);
        } catch (err) {
          const answer = refusalOf(err);
          if (!answer) throw err;
          log.info("email change refused", { reason: (err as Error).name });
          return answer;
        }
        log.info("email change code sent");
        return json(200, { sentTo });
      }

      if (body.code !== undefined) {
        const code = typeof body.code === "string" ? body.code.replace(/\s/g, "") : "";
        if (!/^\d{6}$/.test(code)) return json(400, { error: "bad_request", message: 'The body is {"email": "<the new address>"}, {"code": "<the 6 digits emailed>"} or {}' });
        try {
          await changes().confirm(token, code);
        } catch (err) {
          const answer = refusalOf(err);
          if (!answer) throw err;
          log.info("email change not confirmed", { reason: (err as Error).name });
          return answer;
        }
        const email = await changes().verifiedEmail(caller.username);
        if (!email) throw new Error("The account's email isn't verified after its code was entered");
        const billed = await billing(email);
        log.info("email changed", { billing: billed });
        return json(200, { email, billing: billed });
      }

      if (Object.keys(body).length) return json(400, { error: "bad_request", message: 'The body is {"email": "<the new address>"}, {"code": "<the 6 digits emailed>"} or {}' });
      const email = await changes().verifiedEmail(caller.username);
      if (!email) return json(409, { error: "email_unverified", message: "The account's email isn't verified" });
      const billed = await billing(email);
      log.info("payment customer email synced", { billing: billed });
      return json(200, { email, billing: billed });
    }),
    log,
  );
}
