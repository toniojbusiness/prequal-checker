import { declineCookies } from "../adapters/kit/cookieBanner";
import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its password boxes (create and sign-in) hold 20 characters. */
const PASSWORD_RULE = /^.{6,20}$/;

/**
 * Matco Tools (mechanics' tools), on its own site. Its registration page holds the sign-in form
 * and, beside it, "Create your free account": first and last name, email and one password;
 * "Create Account" makes the account. Its cookie banner is declined.
 */
export default {
  kind: "signup",
  id: "matcotools-signup",
  name: "Matco Tools",
  startUrl: "https://www.matcotools.com/account/registration/",
  allowedDomains: ["matcotools.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form#account-create";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    await declineCookies(ctx.cdp);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Matco Tools takes only passwords of 6 to 20 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
