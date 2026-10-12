import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Piktochart (infographics), on its own site: the free plan. "Sign Up with Email" opens the full
 * name, email and password, under an invisible reCAPTCHA badge (no box); "Sign up for free" creates
 * it.
 */
export default {
  kind: "signup",
  id: "piktochart-signup",
  name: "Piktochart",
  startUrl: "https://create.piktochart.com/users/sign_up/",
  allowedDomains: ["piktochart.com"],
  category: "services",
  emailed: { from: ["piktochart.com"] },
  async fill(ctx) {
    // "Sign Up with Email" opens the email form.
    if (!(await clickButtonIfShown(ctx.cdp, /^sign up with email$/i, 15_000))) await clickLink(ctx.cdp, /^sign up with email$/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up for free$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
