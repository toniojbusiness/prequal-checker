import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its username box is labelled "* Username:", which the global username wording misses for its
 * leading "*": the profile's saved username, or, without one, a question for the user.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "username", ask: [/^\* ?username\b/], controls: ["text"], answer: (p) => (p.username ? text(p.username) : null) }];

/**
 * Universal Cycles' own site: username, password (its confirm box shows once the password is
 * typed), name, email, phone, billing address and a mailing-list box, unticked; "Create Account"
 * makes it.
 */
export default {
  kind: "signup",
  id: "universalcycles-signup",
  name: "Universal Cycles",
  startUrl: "https://www.universalcycles.com/users/signup.php",
  allowedDomains: ["universalcycles.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#signupForm input#password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form: 'form#signupForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
