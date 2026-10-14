import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * FitnessSyncer (a health and fitness data dashboard; the account is free), on its own site:
 * "Sign up for a free FitnessSyncer.com account!" asks the email and the password twice, with a
 * newsletter box left unticked. Its cookie notice is answered "Essential cookies only". "Sign up"
 * creates the account.
 */
export default {
  kind: "signup",
  id: "fitnesssyncer-signup",
  name: "FitnessSyncer",
  startUrl: "https://www.fitnesssyncer.com/sign-up",
  allowedDomains: ["fitnesssyncer.com"],
  category: "fitness",
  async fill(ctx) {
    const form = 'form[name="signup"]';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    await declineCookies(ctx.cdp, { reject: /^essential cookies only$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
