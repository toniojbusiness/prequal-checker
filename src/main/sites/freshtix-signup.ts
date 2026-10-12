import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Freshtix (event tickets), on its own site: a free ticket-buyer account. The sign-in page's
 * "Register" switches to the email, the email again and a password; its button creates the account.
 * The sign-in form is never filled.
 */
export default {
  kind: "signup",
  id: "freshtix-signup",
  name: "Freshtix",
  startUrl: "https://www.freshtix.com/users/sign_in",
  allowedDomains: ["freshtix.com"],
  category: "entertainment",
  async fill(ctx) {
    // Its sign-in page switches to the register form with "Register".
    if (!(await clickButtonIfShown(ctx.cdp, /^register$/i, 15_000))) await clickLink(ctx.cdp, /^register$/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^(register|create account|sign up)$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
