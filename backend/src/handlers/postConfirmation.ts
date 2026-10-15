import { AdminUserGlobalSignOutCommand, CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import type { PostConfirmationTriggerEvent } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { timestamp } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";

/** What signs a user out of every sign-in: Cognito's AdminUserGlobalSignOut, or a test's stand-in. */
export interface SignOut {
  everywhere(userPoolId: string, username: string): Promise<void>;
}

const cognito: SignOut = {
  async everywhere(userPoolId, username) {
    await new CognitoIdentityProviderClient({}).send(new AdminUserGlobalSignOutCommand({ UserPoolId: userPoolId, Username: username }));
  },
};

/**
 * Cognito's post confirmation trigger (infra/lib/auth.ts), for a forgotten password reset
 * (PostConfirmation_ConfirmForgotPassword): every computer signed in to the account is signed out.
 * Cognito's global sign-out revokes its refresh tokens, so none signs in again by itself; and the
 * account's signedOutAt has the backend refuse the access tokens they still hold (401 signed_out,
 * signedOutRefusal), which API Gateway's authorizer would take until they expire, so each is signed
 * out at its next request. The password is changed whatever happens here, so a failure is logged,
 * never thrown back. Anything else Cognito confirms is left as it is.
 */
export function postConfirmationHandler(accounts: () => Accounts, signOut: SignOut = cognito, options: { now?: () => Date; log?: Log } = {}) {
  const now = options.now ?? (() => new Date());
  const log = options.log ?? defaultLog;
  return async (event: PostConfirmationTriggerEvent): Promise<PostConfirmationTriggerEvent> => {
    if (event.triggerSource !== "PostConfirmation_ConfirmForgotPassword") return event;
    const userId = String(event.request.userAttributes.sub ?? "");
    const at = timestamp(now());
    // Both, each whatever the other does: the revoked refresh tokens, and the access tokens refused.
    const [revoked, recorded] = await Promise.allSettled([signOut.everywhere(event.userPoolId, event.userName), userId ? accounts().signOutBefore(userId, at) : Promise.resolve("conflict" as const)]);
    if (revoked.status === "rejected") log.error("password reset: global sign-out failed", { error: revoked.reason instanceof Error ? revoked.reason.name : String(revoked.reason) });
    if (recorded.status === "rejected") log.error("password reset: signedOutAt not recorded", { error: recorded.reason instanceof Error ? recorded.reason.name : String(recorded.reason) });
    // An account that never used the app has no ACCOUNT item, and no sign-in of its to end.
    else log.info("password reset: every computer signed out", { recorded: recorded.value === "written" });
    return event;
  };
}

export const handler = postConfirmationHandler(accountsFromEnvironment);
