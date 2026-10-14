import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * International Hip Dysplasia Institute (hip dysplasia education nonprofit), on WordPress with
 * Ultimate Member. Its register page asks a username (the profile's), first and last name, email,
 * password and confirmation; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "hipdysplasia-signup",
  name: "International Hip Dysplasia Institute",
  startUrl: "https://hipdysplasia.org/register/",
  allowedDomains: ["hipdysplasia.org"],
  category: "health",
  async fill(ctx) {
    const form = 'form:has(input[name="user_password-6767"])';
    await ctx.cdp.waitFor(`${form} input[name="confirm_user_password-6767"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
