import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Kohl's "Join Kohl's Rewards" page is one form: email, mobile number, first and last name,
 * birthday, password twice, a "stay signed in" box, and a reCAPTCHA checkbox, which the run hands
 * to the user before filling. "Create Account" creates the account and enrolls it in the free
 * Kohl's Rewards program, agreeing to its terms by the click itself. The sign-in page's email-first
 * "Continue" leads here for a new email, but in an earlier attempt its email lookup refused the
 * embedded browser (403), so the run starts on this page instead.
 */
export default {
  kind: "signup",
  id: "kohls-signup",
  name: "Kohl's",
  startUrl: "https://www.kohls.com/myaccount/createaccount.jsp",
  allowedDomains: ["kohls.com"],
  // One page, so there is never a button to advance with.
  fill: (ctx) => fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has([name="cpw"])', maxSteps: 2 }),
} satisfies SignupAdapter;
