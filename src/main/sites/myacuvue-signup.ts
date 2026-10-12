import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * MyACUVUE (Johnson & Johnson contact lens rewards), on its Okta sign-in (login.acuvue.com):
 * "Create an account" with the first and last name, email, phone, country and a password. "Sign up"
 * creates the free rewards account.
 */
export default {
  kind: "signup",
  id: "myacuvue-signup",
  name: "MyACUVUE",
  startUrl: "https://app.myacuvue.com/login?isRegistering=true",
  allowedDomains: ["myacuvue.com", "acuvue.com"],
  category: "vision",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
