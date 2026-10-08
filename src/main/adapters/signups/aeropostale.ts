import { fillSteps, scopeTo } from "../stepFiller";
import type { SignupAdapter } from "../types";

/**
 * Aeropostale's create-account page (its sign-in page's "Create an Account" leads there) is one
 * form: name, phone, email, password twice, birth month and day, and optional email and text
 * sign-ups, ending in "Create Account". The footer's newsletter box is left out of the scan.
 */
export const aeropostale: SignupAdapter = {
  kind: "signup",
  id: "aeropostale-signup",
  name: "Aeropostale",
  startUrl: "https://www.aeropostale.com/register/",
  allowedDomains: ["aeropostale.com"],
  async fill(ctx) {
    await scopeTo(ctx.cdp, 'form:has([name="dwfrm_profile_customer_email"])');
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
};
