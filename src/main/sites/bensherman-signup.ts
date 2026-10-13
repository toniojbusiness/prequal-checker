import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ben Sherman (menswear), on its own site: its quick-account page takes first and last name, a phone
 * (required; it sends no code), the email twice, the password twice and an offers-by-email box,
 * unticked if the site ticks it; "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "bensherman-signup",
  name: "Ben Sherman",
  startUrl: "https://www.bensherman.com/QuickAccount",
  allowedDomains: ["bensherman.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = 'form[action="/Checkout/QuickCreateAccount"]';
    await ctx.cdp.waitFor(`${form} input[name="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
