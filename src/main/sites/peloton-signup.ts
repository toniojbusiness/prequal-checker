import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Peloton App Free, on its own site: the free App tier (no card asked). "Sign up with email" opens
 * the email and a password with the membership terms box (ticked), under a reCAPTCHA notice (no
 * box). "Sign Up" creates the account; no paid membership is started.
 */
export default {
  kind: "signup",
  id: "peloton-signup",
  name: "Peloton App Free",
  startUrl: "https://www.onepeloton.com/register",
  allowedDomains: ["onepeloton.com"],
  category: "fitness",
  async fill(ctx) {
    await declineCookies(ctx.cdp);
    if (!(await clickButtonIfShown(ctx.cdp, /^sign up with email$/i, 15_000))) await clickLink(ctx.cdp, /^sign up with email$/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
