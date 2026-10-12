import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ride with GPS (route planning), on its own site: "Sign up with Email" opens "Create a Free
 * Account" with a display name, the email and a password; its button of the same words creates it.
 */
export default {
  kind: "signup",
  id: "ridewithgps-signup",
  name: "Ride with GPS",
  startUrl: "https://ridewithgps.com/signup",
  allowedDomains: ["ridewithgps.com"],
  category: "fitness",
  async fill(ctx) {
    // The email form opens from its own button, a link on some loads.
    if (!(await clickButtonIfShown(ctx.cdp, /^sign up with email$/i, 15_000))) await clickLink(ctx.cdp, /^sign up with email$/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create a free account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
