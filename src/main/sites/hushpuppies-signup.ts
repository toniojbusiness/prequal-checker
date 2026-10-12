import { uncheck, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * "Sign up for emails & get 20% off today!*": its "*" points to the offer's fine print, which
 * would otherwise read as required; the box is unticked like any optional marketing box.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "emailOffers", ask: [/\bsign up for e-?mails\b/], controls: ["checkbox"], answer: () => uncheck() },
];

/**
 * Hush Puppies' own site: its create-account page ("Create Your Account") is one form, drawn by
 * script: first and last name, ZIP code, email and password (8 or more characters, upper and lower
 * case, a number or symbol), then the email-offers box. "Sign Up for Free" creates the account
 * and leaves for the home page. An email with an account is answered "Invalid request; A user
 * already exists with the email ...".
 */
export default {
  kind: "signup",
  id: "hushpuppies-signup",
  name: "Hush Puppies",
  startUrl: "https://www.hushpuppies.com/create-account",
  allowedDomains: ["hushpuppies.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = 'form:has(input[name="zipcode"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up for free$/i, signUp: true, form, questions: QUESTIONS, existingAccount: /\ba user already exists with the e-?mail\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
