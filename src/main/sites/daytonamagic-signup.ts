import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Daytona Magic (magic shop), on WordPress (UsersWP): first and last name, a username (the
 * profile's), email and the password twice; "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "daytonamagic-signup",
  name: "Daytona Magic",
  startUrl: "https://daytonamagic.com/register/",
  allowedDomains: ["daytonamagic.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form.uwp-registration-form";
    await ctx.cdp.waitFor(`${form} input#confirm_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
