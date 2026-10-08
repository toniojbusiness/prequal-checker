import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * Holland America's sign-in page links "Create An Account" (REGISTER) to one registration
 * page: name, an optional booking number, birthday, country, ZIP, email and password, and an
 * email offers box, ending in SUBMIT. No booking is needed.
 */
export default {
  kind: "signup",
  id: "holland-america-signup",
  name: "Holland America Line",
  startUrl: "https://www.hollandamerica.com/en/us/plan-a-cruise/post-booking/registration",
  allowedDomains: ["hollandamerica.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp);
    await ctx.cdp.waitFor('input[name="firstName"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
