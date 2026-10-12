import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Walmart Contacts, on its own site (its own accounts, not Walmart.com's): one form with the name,
 * email, birth date, phone, the password and two text-message opt-in boxes (left unticked). "Create
 * Account" creates it.
 */
export default {
  kind: "signup",
  id: "walmartcontacts-signup",
  name: "Walmart Contacts",
  startUrl: "https://www.walmartcontacts.com/account/registration",
  allowedDomains: ["walmartcontacts.com"],
  category: "vision",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
