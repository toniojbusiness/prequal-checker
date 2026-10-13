import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * LCI Paper (fine papers and envelopes), on WooCommerce. Its account page holds the log-in form and,
 * beside it, the register form: email, first and last name and the password twice; "Register" makes
 * the account.
 */
export default {
  kind: "signup",
  id: "lcipaper-signup",
  name: "LCI Paper",
  startUrl: "https://lcipaper.com/my-account/",
  allowedDomains: ["lcipaper.com"],
  category: "retail-print",
  async fill(ctx) {
    const form = 'form:has(input[name="password2"])';
    await ctx.cdp.waitFor(`${form} input[name="password2"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
