import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Lamps Plus (lighting and home decor stores, California; ships nationwide), on its own site: its
 * create page asks the first and last name, the email and a password, with an offers box,
 * unticked if the site ticks it; "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "lamps-plus-signup",
  name: "Lamps Plus",
  startUrl: "https://www.lampsplus.com/account/create/",
  allowedDomains: ["lampsplus.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form.createAccount__form";
    await ctx.cdp.waitFor(`${form} input#txtPassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
