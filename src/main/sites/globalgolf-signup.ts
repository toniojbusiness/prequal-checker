import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** GlobalGolf (golf equipment), on its own site: its login page holds the sign-in form and, beside it, the sign-up form (name, email, password, birth month and year, and a product-alerts box, left unticked); "Sign-Up" creates the account. */
export default {
  kind: "signup",
  id: "globalgolf-signup",
  name: "GlobalGolf",
  startUrl: "https://www.globalgolf.com/account/login/",
  allowedDomains: ["globalgolf.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = 'form:has(input[type="password"]):has(select)';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign-?up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
