import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Edmunds (car research), on its own site: "My Account Sign-in" takes the email first (Continue,
 * agreeing to its Visitor Agreement), then the password or code step. A free account.
 */
export default {
  kind: "signup",
  id: "edmunds-signup",
  name: "Edmunds",
  startUrl: "https://www.edmunds.com/",
  allowedDomains: ["edmunds.com"],
  category: "services",
  async fill(ctx) {
    // The header's "My Account Sign-in" opens its sign-in panel.
    if (!(await clickButtonIfShown(ctx.cdp, /my account sign-?in/i, 15_000))) await clickLink(ctx.cdp, /my account sign-?in/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^(create account|sign up|continue|finish|submit)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
