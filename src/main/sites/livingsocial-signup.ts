import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * LivingSocial (Groupon's local deals), its own site: its sign-up page (full name, email,
 * password); "Sign Up" creates the account. Its "Keep me signed in" and newsletter boxes are left
 * unticked.
 */
export default {
  kind: "signup",
  id: "livingsocial-signup",
  name: "LivingSocial",
  startUrl: "https://www.livingsocial.com/signup",
  allowedDomains: ["livingsocial.com"],
  category: "retail-general",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="full_name"]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[name="full_name"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
