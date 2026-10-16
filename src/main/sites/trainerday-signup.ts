import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * TrainerDay (an indoor-cycling training app with a free web account), on WordPress: its register
 * page asks the email, a username (the profile's), a password and the required terms box (ticked);
 * "Sign Up" creates the account.
 */
export default {
  kind: "signup",
  id: "trainerday-signup",
  name: "TrainerDay",
  startUrl: "https://www.trainerday.com/register/",
  allowedDomains: ["trainerday.com"],
  category: "fitness",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
