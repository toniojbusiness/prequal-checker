import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Titan Vans (camper-van conversions, Colorado; its parts store account), on its own site: "Create
 * Account" asks "Email or phone number" (the email) and the password twice; "Create Account"
 * creates it.
 */
export default {
  kind: "signup",
  id: "titan-vans-signup",
  name: "Titan Vans",
  startUrl: "https://www.titanvans.com/account/register",
  allowedDomains: ["titanvans.com"],
  category: "travel",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirm_password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
