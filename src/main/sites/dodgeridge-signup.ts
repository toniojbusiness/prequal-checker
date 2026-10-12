import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Dodge Ridge's store, on its own site: "Create your account" with the first and last name,
 * birthday, mobile phone, email and the password twice. "REGISTER" creates the free store account.
 */
export default {
  kind: "signup",
  id: "dodgeridge-signup",
  name: "Dodge Ridge",
  startUrl: "https://shop.dodgeridge.com/customer/register",
  allowedDomains: ["dodgeridge.com"],
  category: "travel",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
