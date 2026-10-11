import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * Meineke's own site: its Car Care Rewards form (first and last name, phone, email, password twice,
 * a terms box); "Create Account" makes it. Its cookie bar is answered "Accept Only Necessary
 * Cookies".
 */
export default {
  kind: "signup",
  id: "meineke-signup",
  name: "Meineke",
  startUrl: "https://www.meineke.com/rewards/register/",
  allowedDomains: ["meineke.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirmPassword"]', 30_000);
    await declineCookies(ctx.cdp, { reject: /^accept only necessary cookies$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[name="confirmPassword"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
