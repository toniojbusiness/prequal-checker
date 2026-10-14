import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Mr & Mrs Smith (IHG's boutique-hotel booking club; membership is free), on its own site: /login
 * holds a sign-in form and the "Join now" form (first and last name, the password twice, country
 * and email), whose "Stay in the loop via email, SMS and post" box is left unticked. "Join now"
 * creates the membership.
 */
export default {
  kind: "signup",
  id: "mrandmrssmith-signup",
  name: "Mr & Mrs Smith",
  startUrl: "https://www.mrandmrssmith.com/login",
  allowedDomains: ["mrandmrssmith.com"],
  category: "travel",
  async fill(ctx) {
    const form = 'form[name="SignupMemberType"]';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join now$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
