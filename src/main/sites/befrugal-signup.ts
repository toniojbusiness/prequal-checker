import { submitEmailStep } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * BeFrugal (cashback), on its own site: a free account. Its sign-up panel takes the email first
 * ("Continue with Email"), then shows a password box under it with the same button, which creates
 * the account and opens the member pages. So the email step is sent here, once, and the button is
 * the create button from then on.
 */
export default {
  kind: "signup",
  id: "befrugal-signup",
  name: "BeFrugal",
  startUrl: "https://www.befrugal.com/Refer-A-Friend/?show=signup",
  allowedDomains: ["befrugal.com"],
  async fill(ctx) {
    await submitEmailStep(ctx, /enter your email address/i, /^continue with email$/i);
    await ctx.cdp.waitFor('input[name="Password"]', 20_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue with email$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
