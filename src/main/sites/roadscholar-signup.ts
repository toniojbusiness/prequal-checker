import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Road Scholar (educational travel), on its own site: a free account from the first and last name,
 * email, the password twice and an e-newsletter box (unticked). "Create an Account" creates it;
 * trips are paid for separately.
 */
export default {
  kind: "signup",
  id: "roadscholar-signup",
  name: "Road Scholar",
  startUrl: "https://www.roadscholar.org/create-an-account",
  allowedDomains: ["roadscholar.org"],
  category: "travel",
  async fill(ctx) {
    // Its cookie dialog holds the form back until it is answered.
    await clickButtonIfShown(ctx.cdp, /^reject all optional cookies$/i, 15_000);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
