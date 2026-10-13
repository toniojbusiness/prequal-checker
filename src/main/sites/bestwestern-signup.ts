import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Best Western Rewards' free program: first and last name, country, state, city, phone and its
 * type, email and password. "Join" makes the account.
 */
export default {
  kind: "signup",
  id: "bestwestern-signup",
  name: "Best Western Rewards",
  startUrl: "https://www.bestwestern.com/en_US/rewards/join.html",
  allowedDomains: ["bestwestern.com"],
  category: "travel",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^join$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
