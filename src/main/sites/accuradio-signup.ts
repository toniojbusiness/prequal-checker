import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * AccuRadio (internet radio), on its own site: a free account from one form with the email, the
 * password twice, birthday, ZIP and gender. "Sign Up" creates it.
 */
export default {
  kind: "signup",
  id: "accuradio-signup",
  name: "AccuRadio",
  startUrl: "https://www.accuradio.com/sign-up",
  allowedDomains: ["accuradio.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
