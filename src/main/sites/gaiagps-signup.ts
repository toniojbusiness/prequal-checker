import { clickButtonIfShown } from "../adapters/kit/popups";
import { clickLink } from "../adapters/kit/links";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Gaia GPS (trail maps), on Outside's sign-in (one account across Outside's sites): the home page's
 * header "Sign Up" opens a "Sign Up, It's free!" dialog with the email and a password, under a
 * reCAPTCHA notice (no box). Its own "Sign Up" creates the account.
 */
export default {
  kind: "signup",
  id: "gaiagps-signup",
  name: "Gaia GPS",
  startUrl: "https://www.gaiagps.com/",
  allowedDomains: ["gaiagps.com"],
  category: "fitness",
  platform: "outside",
  async fill(ctx) {
    // The header's Sign Up is a link on some loads and a button on others.
    if (!(await clickButtonIfShown(ctx.cdp, /^sign up$/i, 15_000))) await clickLink(ctx.cdp, /^sign up$/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
