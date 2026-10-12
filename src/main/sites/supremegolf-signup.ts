import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Supreme Golf (tee times), on its own site: "Continue with Email" opens a free account form with
 * the first and last name, email, a password, country and ZIP, under an invisible reCAPTCHA badge
 * (no box). "Create Account" creates it.
 */
export default {
  kind: "signup",
  id: "supremegolf-signup",
  name: "Supreme Golf",
  startUrl: "https://supremegolf.com/sign-up",
  allowedDomains: ["supremegolf.com"],
  category: "fitness",
  async fill(ctx) {
    // The email form opens from its own button, a link on some loads.
    if (!(await clickButtonIfShown(ctx.cdp, /^continue with email$/i, 15_000))) await clickLink(ctx.cdp, /^continue with email$/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
