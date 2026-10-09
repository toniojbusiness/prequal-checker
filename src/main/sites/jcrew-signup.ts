import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The form holds an unlabelled box named "name" (autocomplete "new-password"), drawn with no size
 * and out of the tab order: a decoy for bots, which stays empty.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "decoy", ask: [/^name \| new-password$/], controls: ["text"], answer: () => leave() },
];

/**
 * J.Crew's /r/login opens the J.Crew Passport sign-in dialog over the home page; its "Sign up"
 * button (described by "signup-account-message") turns it into the sign-up form: email, a
 * password, the country (United States already chosen), an optional mobile number and birthday
 * month and day, and optional "Keep me signed in" and promotional texts boxes, left as they are.
 * Its button reads "SIGN UP & VERIFY EMAIL" while email verification is on (else "Sign Up"); the
 * click agrees to the J.Crew Passport terms "and to receiving marketing emails", with no box to
 * opt out (the run unticks only optional marketing boxes, so this is unchanged), and emails a
 * one-time passcode whose screen ("We’ve sent a one time passcode to") goes to the user, or
 * Gmail types it from the email (see SignupAdapter.emailed); the site creates the account once
 * it is entered. An email already in use gets "This email is already in use. Please sign in." in
 * reply. The footer's newsletter box has a "sign up" button of its own, so the scan is kept to
 * the dialog's form. Madewell, in the same group, keeps separate accounts on a different
 * storefront (madewell-signup).
 */
export default {
  kind: "signup",
  id: "jcrew-signup",
  name: "J.Crew",
  startUrl: "https://www.jcrew.com/r/login",
  allowedDomains: ["jcrew.com"],
  emailed: { from: ["jcrew.com"] },
  async fill(ctx) {
    await ctx.cdp.click('button[aria-describedby="signup-account-message"]', 30_000);
    await ctx.cdp.waitFor('form[aria-labelledby="signup-title"]', 15_000);
    // One step, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^sign up( & verify email)?$/i,
      signUp: true,
      form: 'form[aria-labelledby="signup-title"]',
      questions: QUESTIONS,
      blockers: [{ text: /we[’']ve sent a one time passcode to/i, what: "the one-time passcode J.Crew emailed you", emailed: true }],
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
