import { leave, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its two referral boxes are for a code from a friend, which the profile has none of. */
const QUESTIONS: SiteQuestion[] = [{ id: "referral", ask: [/\breferr?al\b/, /\breferred\b/], controls: ["text", "select"], answer: () => leave() }];

/**
 * Havenly's free account (online interior design): "Sign Up And Get Matched" asks name, email and
 * password. "Create account" ("Sign Up to Get Started" before) makes it.
 */
export default {
  kind: "signup",
  id: "havenly-signup",
  name: "Havenly",
  startUrl: "https://havenly.com/users/add",
  allowedDomains: ["havenly.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^(sign up to get started|create account)$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
