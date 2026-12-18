import { waitForBox } from "../adapters/kit/signupSteps";
import { uncheck, type SiteQuestion } from "../adapters/questions";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The create form's two offers boxes, "Email me the latest news and offers.*" and "Text me the
 * latest news and offers.*": their `*` only points to the fine print ("*Unsubscribe at any time"),
 * so they read as required, though the form leaves them optional. They stay unticked.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "offersOptIn", ask: [/\b(email|text) me the latest news and offers\b/], controls: ["checkbox"], answer: () => uncheck() },
];

/**
 * Cozey (furniture), on its own sign-in. Its account page opens on "Log in to my Cozey account",
 * an email box whose "Continue" signs in, so a run that typed the email there never made an
 * account. "Create an account" under it swaps in the create form: first and last name, the email
 * and two offers boxes (see QUESTIONS); its "Continue" sends a 6-digit code to the email, read
 * from Gmail, which makes the account. No password is asked.
 */
export default {
  kind: "signup",
  id: "cozey-signup",
  name: "Cozey",
  startUrl: "https://www.cozey.com/en-us/customers/auth/login",
  allowedDomains: ["cozey.com"],
  emailed: { from: ["cozey.com"] },
  category: "retail-home",
  async fill(ctx) {
    await clickButton(ctx.cdp, /^create an account$/i, 30_000);
    await waitForBox(ctx, /\bfirst ?name\b/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, maxSteps: 3 });
  },
} satisfies SignupAdapter;
