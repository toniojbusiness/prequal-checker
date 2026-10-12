import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Connecticut Science Center, on its own site: "Account Creation" with a prefix, first and last
 * name, an optional suffix, phone, address, city, state, ZIP, country, email and the password
 * twice. "Create New Account" creates the free ticketing account.
 */
export default {
  kind: "signup",
  id: "ctsciencecenter-signup",
  name: "Connecticut Science Center",
  startUrl: "https://www.ctsciencecenter.org/account/register",
  allowedDomains: ["ctsciencecenter.org"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create new account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
