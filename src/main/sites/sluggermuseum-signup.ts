import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Louisville Slugger Museum & Factory, on its own site: "Register" with the email, first and last
 * name, the password twice and an "Allow marketing emails" box (unticked), under an invisible
 * reCAPTCHA (no box). "REGISTER" creates the free store and ticket account.
 */
export default {
  kind: "signup",
  id: "sluggermuseum-signup",
  name: "Louisville Slugger Museum & Factory",
  startUrl: "https://www.sluggermuseum.com/register",
  allowedDomains: ["sluggermuseum.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
