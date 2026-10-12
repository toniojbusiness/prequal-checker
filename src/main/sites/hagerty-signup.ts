import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Hagerty (collector car insurance and valuation), on its own sign-in (login.hagerty.com): "Create
 * account" takes the email first ("Verify"), then a code it emails, which Gmail types, then the
 * account step. A free Hagerty ID.
 */
export default {
  kind: "signup",
  id: "hagerty-signup",
  name: "Hagerty",
  startUrl: "https://www.hagerty.com/apps/-/account",
  allowedDomains: ["hagerty.com"],
  category: "services",
  emailed: { from: ["hagerty.com"] },
  async fill(ctx) {
    // Its account page opens the sign-in, whose "Create account" opens the email step.
    if (!(await clickButtonIfShown(ctx.cdp, /create account/i, 15_000))) await clickLink(ctx.cdp, /create account/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^verify$/i, submit: /^(create account|sign up|continue|finish|submit)$/i, signUp: true, maxSteps: 5 });
  },
} satisfies SignupAdapter;
