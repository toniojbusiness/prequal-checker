import { uncheck, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * "Sign up for emails & get 10% off today!*", which the site ticks itself: its "*" points to the
 * offer's fine print, which would otherwise read as required, and the form's own rules leave the
 * box optional, so it is unticked like any optional marketing box.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "emailOffers", ask: [/\bsign up for e-?mails\b/], controls: ["checkbox"], answer: () => uncheck() },
];

/**
 * DSW's create-account page ("Create Your Free Account") is one form: first and last name, ZIP
 * code, email and password (8 or more characters, upper and lower case, a number or symbol), then
 * the email-offers box. "Sign Up for Free" creates the free VIP account and agrees to the VIP
 * Program Terms by the click itself. The footer's newsletter box has its own "Submit" button,
 * outside the form. The VIP sign-up pop-up other pages open never opens on this one.
 */
export default {
  kind: "signup",
  id: "dsw-signup",
  name: "DSW",
  startUrl: "https://www.dsw.com/create-account",
  allowedDomains: ["dsw.com"],
  async fill(ctx) {
    // The page's scripts draw the form after it loads.
    const form = 'form:has(input[name="zipcode"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up for free$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
