import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Living Spaces' sign-in page shows "Create Your Account" (email, first and last name, a
 * password) beside "Sign Into Account"; the scan is kept to the create form, whose "Create
 * Account" agrees to the Terms of Use by the click itself. The site takes a password of 6 to 25
 * characters with a lowercase letter and one of !~@#$%^&*; one it won't take goes to the user.
 */
export default {
  kind: "signup",
  id: "livingspaces-signup",
  name: "Living Spaces",
  startUrl: "https://www.livingspaces.com/user/sign-in",
  allowedDomains: ["livingspaces.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('#register-form input[name="registerPassword"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: "#register-form", maxSteps: 2 });
  },
} satisfies SignupAdapter;
