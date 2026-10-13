import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * BaBylissPRO (pro hair tools; Conair's US store), on Salesforce Commerce Cloud. Its log-in page's "Create Account" shows
 * the create form on the page: first and last name, phone, the email twice, the password twice and
 * a promotions box, unticked if the site ticks it; "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "babylisspro-signup",
  name: "BaBylissPRO",
  startUrl: "https://www.babylisspro.com/login",
  allowedDomains: ["babylisspro.com"],
  platform: "sfcc",
  category: "retail-beauty",
  async fill(ctx) {
    await clickButton(ctx.cdp, /^create (an )?account$/i);
    const form = 'form:has(input[name="dwfrm_profile_login_passwordconfirm"])';
    await ctx.cdp.waitFor(`${form} input[name="dwfrm_profile_login_passwordconfirm"]`, 30_000);
    // One step, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
