import type { PreSignUpTriggerEvent } from "aws-lambda";
import { type Dns, emailProblem, PROBLEM_MESSAGES, systemDns } from "../lib/emailCheck.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";

/**
 * Cognito's pre sign-up trigger (infra/lib/auth.ts): no code is emailed when an account is made in
 * the app, so its email is checked here instead (emailCheck.ts), and an account that passes is
 * confirmed and its email verified at once: the customer signs in straight away, and a forgotten
 * password can be reset to that address. One that doesn't is refused with why, which Cognito
 * answers the app (UserLambdaValidationException), and no account is made.
 *
 * Accounts an administrator makes (the owner's testers, the owner's own with the admin script) are
 * left as they are: whoever made them gave the address, and set it verified.
 */
export function preSignUpHandler(dns: () => Dns = systemDns, log: Log = defaultLog) {
  return async (event: PreSignUpTriggerEvent): Promise<PreSignUpTriggerEvent> => {
    if (event.triggerSource !== "PreSignUp_SignUp") return event;
    const problem = await emailProblem(String(event.request.userAttributes.email ?? ""), dns());
    if (problem) {
      // Why, never the address.
      log.info("sign-up refused", { reason: problem });
      throw new Error(PROBLEM_MESSAGES[problem]);
    }
    log.info("sign-up confirmed");
    event.response.autoConfirmUser = true;
    event.response.autoVerifyEmail = true;
    return event;
  };
}

export const handler = preSignUpHandler();
