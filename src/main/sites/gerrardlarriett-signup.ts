import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Gerrard Larriett (pet odor and aromatherapy products), on WooCommerce: its account page's register form takes the email alone; "Register" creates the account and emails a link to set its password, opened from Gmail. */
export default {
  kind: "signup",
  id: "gerrardlarriett-signup",
  name: "Gerrard Larriett",
  startUrl: "https://www.gerrardlarriett.com/my-account/",
  allowedDomains: ["gerrardlarriett.com"],
  emailed: { from: ["gerrardlarriett.com"], link: "gerrardlarriett.com" },
  category: "retail-home",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
