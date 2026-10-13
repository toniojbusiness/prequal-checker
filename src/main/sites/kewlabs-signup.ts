import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Kew Labs (hidden wireless chargers), on WooCommerce: its account page's register form takes the email alone (its hidden CleanTalk box is left alone); "Register" creates the account and emails a link to set its password, opened from Gmail. */
export default {
  kind: "signup",
  id: "kewlabs-signup",
  name: "Kew Labs",
  startUrl: "https://kewlabstech.com/my-account/",
  allowedDomains: ["kewlabstech.com"],
  emailed: { from: ["kewlabstech.com"], link: "kewlabstech.com" },
  category: "retail-electronics",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
