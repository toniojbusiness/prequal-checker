import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * PictureFrames.com's own site: email twice, first and last name, password and an account type
 * (Personal, as the site has it), with an invisible reCAPTCHA (no box); "Sign up" makes the
 * account.
 */
export default {
  kind: "signup",
  id: "pictureframes-signup",
  name: "PictureFrames.com",
  startUrl: "https://www.pictureframes.com/account/signup",
  allowedDomains: ["pictureframes.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#accountSignupForm input#password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form#accountSignupForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
