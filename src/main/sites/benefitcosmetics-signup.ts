import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Benefit Cosmetics' create-account page is one form (the free "Friends with Benefit" rewards
 * account): first and last name, email and password each twice, an optional birth month (the
 * day box shows once a month is chosen), an optional phone number and a marketing-texts box,
 * left as it is. "Create An Account" stays greyed out until the form is valid, and clicking it
 * agrees to the terms; there is no terms box. Its own wording says creating the account also
 * consents to Benefit's marketing emails, and a hidden, pre-ticked "add to email list" box sends
 * that consent, with no way to opt out on the form. The footer's newsletter box, with its own
 * required consent box and "Join the Fun" button, is left out of the scan.
 */
export default {
  kind: "signup",
  id: "benefitcosmetics-signup",
  name: "Benefit Cosmetics",
  startUrl: "https://www.benefitcosmetics.com/en-us/account/register",
  allowedDomains: ["benefitcosmetics.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="dwfrm_profile_customer_firstname"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form: 'form[name="dwfrm_profile"]', maxSteps: 2 });
  },
} satisfies SignupAdapter;
