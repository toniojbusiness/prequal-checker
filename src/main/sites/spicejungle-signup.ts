import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Spice Jungle (spices and herbs), on Magento with its own registration form: its basic
 * (individual) form takes first and last name, email and the password twice, with a newsletter box,
 * unticked if the site ticks it; "Create Account" makes the account. The company form beside it is
 * never filled.
 */
export default {
  kind: "signup",
  id: "spicejungle-signup",
  name: "Spice Jungle",
  startUrl: "https://www.spicejungle.com/customer-registration",
  allowedDomains: ["spicejungle.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.ktpl-basic-registration";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
