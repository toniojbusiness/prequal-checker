import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * TVmaze (TV tracking), on its own site: "Create a TVmaze account" with a username, the email and
 * the password twice. "Signup" creates the free account.
 */
export default {
  kind: "signup",
  id: "tvmaze-signup",
  name: "TVmaze",
  startUrl: "https://www.tvmaze.com/account/register",
  allowedDomains: ["tvmaze.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^signup$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
