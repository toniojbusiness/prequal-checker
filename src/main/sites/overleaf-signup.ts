import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Overleaf (LaTeX editor), on its own site: the free plan from the email and a password, under
 * reCAPTCHA v3 (no box). "Create account" creates it; it emails a confirmation link, which Gmail
 * opens.
 */
export default {
  kind: "signup",
  id: "overleaf-signup",
  name: "Overleaf",
  startUrl: "https://www.overleaf.com/register",
  allowedDomains: ["overleaf.com"],
  category: "education",
  emailed: { from: ["overleaf.com"], link: "overleaf.com" },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
