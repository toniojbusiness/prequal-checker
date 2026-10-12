import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Odin Project (web development curriculum), on its own site: a free account from a username,
 * the email and the password twice. "Sign up" creates it.
 */
export default {
  kind: "signup",
  id: "theodinproject-signup",
  name: "The Odin Project",
  startUrl: "https://www.theodinproject.com/sign_up",
  allowedDomains: ["theodinproject.com"],
  category: "education",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
