import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Bergdorf Goodman's register page is one form: first and last name, email, password twice (more
 * than 9 characters, letters and numbers, upper and lower case, a special character, no more than
 * 2 repeated in a row), an optional birth month and day, and an optional "Mostly interested in"
 * choice, ending in "REGISTER", which agrees to the terms by the click itself. DataDome often
 * shows its CAPTCHA in place of the page; the run hands it to the user.
 */
export default {
  kind: "signup",
  id: "bergdorf-goodman-signup",
  name: "Bergdorf Goodman",
  startUrl: "https://www.bergdorfgoodman.com/e/register",
  allowedDomains: ["bergdorfgoodman.com"],
  // One page, so there is never a button to advance with.
  fill: (ctx) =>
    fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form:has([name="confirmPassword"])', maxSteps: 2 }),
} satisfies SignupAdapter;
