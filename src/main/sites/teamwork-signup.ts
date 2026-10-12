import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Teamwork.com (project management), on its own site: the free plan from the work email, a password
 * and the full name, with an EU-hosting box and a news box left unticked, under an invisible
 * reCAPTCHA badge (no box). "Get started for free" creates it.
 */
export default {
  kind: "signup",
  id: "teamwork-signup",
  name: "Teamwork.com",
  startUrl: "https://www.teamwork.com/signup/",
  allowedDomains: ["teamwork.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^get started for free$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
