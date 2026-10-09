import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Company Store (Salesforce Commerce Cloud) signs in and creates accounts on /login, whose
 * "Create Account" tab shows the registration form: first and last name, a phone number (all
 * required), the email, an optional birth month ("Enter your birth month to receive a gift"),
 * and a password twice, ending in "Create Account", which posts the form and creates the
 * account. The "Join our e-mail list for 25% off your order" box starts ticked and is
 * unticked; the text-marketing and Comfort Rewards boxes are optional and left as they are.
 * The phone box unlocks nothing: the texts box stays optional. There is no terms box. The
 * sign-in and order-tracking forms beside it and the footer's email sign-up are left out of
 * the scan. The site scores the submit with an invisible reCAPTCHA, which asks nothing on the
 * page.
 */
export default {
  kind: "signup",
  id: "company-store-signup",
  name: "The Company Store",
  startUrl: "https://www.thecompanystore.com/login",
  allowedDomains: ["thecompanystore.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    await cdp.waitFor("#register-tab", 30_000);
    await cdp.click("#register-tab");
    await cdp.waitFor("#registration-form-fname", 10_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form: "form.registration-form",
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
