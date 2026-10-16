import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Upsie (device and appliance warranties, AKKO), on its own site: "Create account" asks the first
 * and last name, a phone number, the email and the password twice, beside a newsletter box
 * (unticked); "Sign Up" creates the free account. Warranties are bought separately, never here.
 */
export default {
  kind: "signup",
  id: "upsie-signup",
  name: "Upsie",
  startUrl: "https://www.upsie.com/create-account",
  allowedDomains: ["upsie.com"],
  category: "services",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirmPassword"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
