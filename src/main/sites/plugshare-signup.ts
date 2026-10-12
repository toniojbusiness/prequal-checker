import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * PlugShare (EV charging map), on its own site: the home page's "Register" dialog with the email
 * and a password (8 or more, upper and lower case and a digit). "CREATE ACCOUNT" creates the free
 * driver account; a confirmation code it emails follows, which Gmail types.
 */
export default {
  kind: "signup",
  id: "plugshare-signup",
  name: "PlugShare",
  startUrl: "https://www.plugshare.com/",
  allowedDomains: ["plugshare.com"],
  category: "services",
  emailed: { from: ["plugshare.com"] },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
