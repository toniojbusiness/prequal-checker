import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * BBC, on its own sign-in (account.bbc.com): the email comes first (Continue), then the password
 * and birthday steps; a verification link it emails follows, which Gmail opens. A free account,
 * open outside the UK.
 */
export default {
  kind: "signup",
  id: "bbc-signup",
  name: "BBC",
  startUrl: "https://account.bbc.com/register",
  allowedDomains: ["bbc.com", "bbc.co.uk"],
  category: "entertainment",
  emailed: { from: ["bbc.co.uk", "bbc.com"], link: "bbc.co.uk" },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^(register|create account|sign up|continue)$/i, signUp: true, maxSteps: 6 });
  },
} satisfies SignupAdapter;
