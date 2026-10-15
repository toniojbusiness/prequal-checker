import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Human Rights Education Associates (human-rights education and online courses), on WooCommerce: My
 * Account's Register form asks the email and a password, optional first and last name and a
 * username (the profile's); "Register" creates the account. The Log in form beside it is never
 * filled.
 */
export default {
  kind: "signup",
  id: "hrea-signup",
  name: "Human Rights Education Associates",
  startUrl: "https://hrea.org/my-account/",
  allowedDomains: ["hrea.org"],
  category: "education",
  async fill(ctx) {
    const form = "form.register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
