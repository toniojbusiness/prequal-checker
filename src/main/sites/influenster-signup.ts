import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Influenster (product reviews and free sample boxes, a Bazaarvoice company), on its own Next.js
 * site: "Sign up" asks the email and a password; its "sign up" button creates the account. The
 * interest questions after it are onboarding and left alone.
 */
export default {
  kind: "signup",
  id: "influenster-signup",
  name: "Influenster",
  startUrl: "https://www.influenster.com/registration?returnPath=%2F",
  allowedDomains: ["influenster.com"],
  category: "entertainment",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
