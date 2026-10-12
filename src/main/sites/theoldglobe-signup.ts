import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Old Globe (theater, San Diego), on its own site: the Register page with the email, the
 * password twice, first and last name, mobile and home phone, address, city, state, ZIP and
 * country. "Register" creates the free ticketing account.
 */
export default {
  kind: "signup",
  id: "theoldglobe-signup",
  name: "The Old Globe",
  startUrl: "https://www.theoldglobe.org/account/register/index.aspx",
  allowedDomains: ["theoldglobe.org"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
