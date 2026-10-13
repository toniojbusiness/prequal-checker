import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Rebdolls (plus-size fashion and swimwear), on WooCommerce: its account page's register form takes a username and the email; "Register" creates the account and emails a link to set its password, opened from Gmail. */
export default {
  kind: "signup",
  id: "rebdolls-signup",
  name: "Rebdolls",
  startUrl: "https://www.rebdolls.com/my-account/",
  allowedDomains: ["rebdolls.com"],
  emailed: { from: ["rebdolls.com"], link: "rebdolls.com" },
  category: "retail-apparel",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
