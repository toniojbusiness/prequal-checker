import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * StubWire (concert and sports tickets), on its own site: a free ticket-buyer account from one form
 * with the first and last name, the email twice, the password twice, ZIP, phone, birthday and
 * gender. "Create Account" creates it.
 */
export default {
  kind: "signup",
  id: "stubwire-signup",
  name: "StubWire",
  startUrl: "https://www.stubwire.com/account/register.php",
  allowedDomains: ["stubwire.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
