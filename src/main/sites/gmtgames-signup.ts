import { check, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its required over-13 box ("You Must Be Over 13 To Purchase or have Parental Consent"). */
const QUESTIONS: SiteQuestion[] = [{ id: "ageAffirmation", ask: [/^i am over 13 years old\b/], controls: ["checkbox"], answer: () => check() }];

/**
 * GMT Games (board and war game publisher and store, California), on its own site: /account/create
 * asks first and last name, the email, the password twice (at least 5 characters) and a required
 * phone ("We will only use your phone number to contact you with questions about your order"; no
 * code is sent), with the required "I am over 13 years old" box, ticked (see QUESTIONS), and "OK To Email", left
 * unticked; "Create Account" creates the account.
 */
export default {
  kind: "signup",
  id: "gmtgames-signup",
  name: "GMT Games",
  startUrl: "https://www.gmtgames.com/account/create",
  allowedDomains: ["gmtgames.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form[action="/account/create"]';
    await ctx.cdp.waitFor(`${form} #Account_PasswordConfirmation`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
