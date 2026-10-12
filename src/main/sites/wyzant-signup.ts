import { clickLink } from "../adapters/kit/links";
import { withPasswordRule } from "../adapters/kit/password";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Wyzant's rule: 10 or more characters, with an upper and a lower case letter, a digit and a symbol. */
const PASSWORD_RULE = (password: string) => password.length >= 10 && /[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password);

/**
 * Wyzant (tutoring), on its own site: a free student account (tutors are paid per lesson). "Sign
 * up with email" opens the email, a password, first and last name, the time zone (as the site
 * picks it), a how-heard list and marketing boxes (unticked). "Sign up" creates it.
 */
export default {
  kind: "signup",
  id: "wyzant-signup",
  name: "Wyzant",
  startUrl: "https://www.wyzant.com/signup",
  allowedDomains: ["wyzant.com"],
  category: "education",
  async fill(ctx) {
    if (!(await clickButtonIfShown(ctx.cdp, /^sign up with email$/i, 15_000))) await clickLink(ctx.cdp, /^sign up with email$/i);
    await waitForBox(ctx, /e-?mail/i);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Wyzant takes only passwords of 10 or more characters with upper and lower case letters, a digit and a symbol");
    return fillSteps(run, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
