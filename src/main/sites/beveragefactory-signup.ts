import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Beverage Factory (kegerators, wine coolers and drink appliances), on its own site: first and last
 * name, email, the password twice and a special-offers box, unticked if the site ticks it; "Submit"
 * makes the account. The footer's newsletter "Sign Up" is never clicked.
 */
export default {
  kind: "signup",
  id: "beveragefactory-signup",
  name: "Beverage Factory",
  startUrl: "https://www.beveragefactory.com/account_create.php",
  allowedDomains: ["beveragefactory.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[name="customers_profile_password_confirm"])';
    await ctx.cdp.waitFor(`${form} input[name="customers_profile_password_confirm"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
