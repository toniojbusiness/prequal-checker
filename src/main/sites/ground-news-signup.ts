import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ground News, on its own site: a free account from the email and a password. "Create Account"
 * creates it.
 */
export default {
  kind: "signup",
  id: "ground-news-signup",
  name: "Ground News",
  startUrl: "https://ground.news/register",
  allowedDomains: ["ground.news"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue with email$/i, submit: /^create account$/i, signUp: true, maxSteps: 3 });
  },
} satisfies SignupAdapter;
