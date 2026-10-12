import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * FLO (EV charging), on its own site: a free driver account from one form with the first and last
 * name, phone, email, a password, ZIP and an offers box (unticked). "Create account" creates it; it
 * emails a code that confirms the address, which Gmail types.
 */
export default {
  kind: "signup",
  id: "flo-signup",
  name: "FLO",
  startUrl: "https://account.flo.com/Account/SignUp",
  allowedDomains: ["flo.com"],
  category: "services",
  emailed: { from: ["flo.com"] },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
