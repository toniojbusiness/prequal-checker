import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const globalQuestion = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

/** The last-name box's own label says "First Name" (aria-label), so it is known by its name. */
const QUESTIONS: SiteQuestion[] = [{ ...globalQuestion("lastName"), ask: [/\bloyalty_last_name\b/] }];

/**
 * Emagine Entertainment (Emagine Rewards), on its own site. Its rewards sign-up page is one form:
 * first and last name (see QUESTIONS), birthday, gender, optional home and mobile phones, a username, email, the
 * password twice and a required box agreeing to the Terms and Conditions, which is ticked.
 * "Create Account" creates the account. The sign-in and password forms below it are left alone.
 */
export default {
  kind: "signup",
  id: "emagine-signup",
  name: "Emagine Entertainment",
  startUrl: "https://www.emagine-entertainment.com/emagine-rewards/sign-up/",
  allowedDomains: ["emagine-entertainment.com"],
  async fill(ctx) {
    const form = "form.js-LoyaltySignUpForm";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
