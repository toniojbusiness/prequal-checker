import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Scientific American, on its own sign-in (id.scientificamerican.com): "Create your account to
 * continue" with the first and last name, email, a password and two newsletter and offers boxes
 * (unticked). "Continue" creates the free registered-reader account.
 */
export default {
  kind: "signup",
  id: "scientificamerican-signup",
  name: "Scientific American",
  startUrl: "https://id.scientificamerican.com/u/signup",
  allowedDomains: ["scientificamerican.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
