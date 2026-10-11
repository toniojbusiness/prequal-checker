import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Line 6, on its own site. Its create page is one form: email, a username, first and last name,
 * the password twice, country and a products-and-promotions box (unticked if the site ticks it).
 * "Create your Line 6 account" creates the account. A box hidden by its style sheet is a honeypot,
 * never shown, so never typed into. Its reCAPTCHA v3 scores only.
 */
export default {
  kind: "signup",
  id: "line6-signup",
  name: "Line 6",
  startUrl: "https://line6.com/account/create.html",
  allowedDomains: ["line6.com"],
  async fill(ctx) {
    const form = "form#l6create";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create your line 6 account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
