import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** The create form, told from the sign-in form beside it by its password confirmation box. */
const FORM = 'form:has(input[name="PasswordConfirmation"])';

/**
 * Miles Kimball's storefronts (Miles Kimball, Walter Drake, Easy Comforts, Collections Etc.) run
 * one platform, each with its own accounts. Each one's /login-page holds the sign-in form and,
 * under "Don't have account?", the create form: first and last name, email, "Create Password" and
 * "Reenter to Confirm Password". Its "Create Account" makes the account. The page loads reCAPTCHA
 * v3, which scores the visit and asks nothing.
 */
export function milesKimballSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/login-page`,
    allowedDomains: [domain],
    // Named as the brand names itself, rather than after this file.
    platform: "Miles Kimball",
    async fill(ctx) {
      await ctx.cdp.waitFor(`${FORM} input[name="FirstName"]`, 30_000);
      // One form, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, maxSteps: 2 });
    },
  };
}
