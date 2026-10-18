import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Risse Brothers School Uniforms (school uniforms, Florida), on its own store: its new-customer
 * form asks the name, the address, a daytime phone (no code is texted), the email and a password
 * of 6 to 14 characters twice (its form's own rule); "Submit" makes the account. The page's
 * log-in form and its guest form (which asks a school's access code, for buying) are never filled.
 */
export default {
  kind: "signup",
  id: "risse-brothers-signup",
  name: "Risse Brothers School Uniforms",
  startUrl: "https://www.rissebrothers.com/store/site/customer.cfm?mode=newCustomer",
  allowedDomains: ["rissebrothers.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = "form#customer-form";
    await ctx.cdp.waitFor(`${form} input#password2`, 30_000);
    const run = withPasswordRule(ctx, /^.{6,14}$/, "Risse Brothers takes only passwords of 6 to 14 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
