import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Disabled Person, the nonprofit job board for people with disabilities, on its own Rails site:
 * "Create A New Account" (form `#new_user`) asks a name, a username (the profile's), the email and
 * a password twice (6 or more characters), beside newsletter and job-fair boxes (unticked);
 * "Sign up" creates the account.
 */
export default {
  kind: "signup",
  id: "disabledperson-signup",
  name: "Disabled Person",
  startUrl: "https://www.disabledperson.com/signup",
  allowedDomains: ["disabledperson.com"],
  category: "services",
  async fill(ctx) {
    const form = "form#new_user";
    await ctx.cdp.waitFor(`${form} input[name="user[password_confirmation]"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
