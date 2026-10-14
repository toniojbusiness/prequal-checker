import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Find Me Gluten Free (gluten-free restaurant reviews and dining guide), on its own site. Its
 * register page is one form: email, first name and the password twice; "Sign Up" makes the free
 * account.
 */
export default {
  kind: "signup",
  id: "findmeglutenfree-signup",
  name: "Find Me Gluten Free",
  startUrl: "https://www.findmeglutenfree.com/register",
  allowedDomains: ["findmeglutenfree.com"],
  category: "dining",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
