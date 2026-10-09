import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Belk's create-account page (the sign-in page's "Don't have an account? Create Account") is one
 * form: first and last name, an optional phone, email, password twice, a "Keep me signed in" box
 * and a "Communication Preferences" switch for promotional email, which starts off and is left as
 * it is. "Create Account" stays greyed out until the form is filled, and agrees to the privacy
 * policy and terms by the click itself. The footer's email sign-up has its own email box and
 * "Sign Up" button, so the scan is kept to the account form. HUMAN's press-and-hold bot check
 * sometimes opens over the page on first load; the run hands it to the user.
 */
export default {
  kind: "signup",
  id: "belk-signup",
  name: "Belk",
  startUrl: "https://www.belk.com/create-account-registry/",
  allowedDomains: ["belk.com"],
  // One page, so there is never a button to advance with.
  fill: (ctx) =>
    fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has([name="confirmPassword"])', maxSteps: 2 }),
} satisfies SignupAdapter;
