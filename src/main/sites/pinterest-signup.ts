import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Pinterest's free account: the home page's "Sign up" opens its join dialog with email, password
 * and birthday. "Continue" makes the account, and a confirmation email follows. The dialog then
 * moves on to its own onboarding ("Nice to meet you! What's your name?"), which says it was made.
 */
export default {
  kind: "signup",
  id: "pinterest-signup",
  name: "Pinterest",
  startUrl: "https://www.pinterest.com/",
  allowedDomains: ["pinterest.com", "pinimg.com"],
  category: "entertainment",
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^sign up$/i, 20_000);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, madeText: /\bnice to meet you! what.s your name\b/i, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
