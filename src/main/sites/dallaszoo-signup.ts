import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Dallas Zoo, on its Tessitura account host (account.dallaszoo.com): "Register for a New Account"
 * with the first and last name, email and date of birth. "Create Account" creates the free
 * ticketing account; the password is set from a link it emails, which Gmail opens.
 */
export default {
  kind: "signup",
  id: "dallaszoo-signup",
  name: "Dallas Zoo",
  startUrl: "https://account.dallaszoo.com/account/register",
  allowedDomains: ["dallaszoo.com"],
  category: "entertainment",
  platform: "tessitura",
  emailed: { from: ["dallaszoo.com"], link: "dallaszoo.com" },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
