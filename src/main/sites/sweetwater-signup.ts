import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickLink } from "../adapters/kit/links";

/** FusionAuth's register form; the page holds only it and the Apple and Google buttons. */
const FORM = 'form:has(input[name="user.email"])';

/**
 * Sweetwater's sign-in (/auth/signin) redirects to its FusionAuth login page on
 * fusionauth.sweetwater.com, whose "New to Sweetwater? Create an account" link opens the register
 * form ("Create your Account"): email, password, first and last name, an optional phone number
 * and a "Keep me signed in" box, ending in "Create your Account". There is no terms box and no
 * CAPTCHA was seen. The register address carries the sign-in's OAuth parameters, so the run
 * starts on the sign-in page. When the store is busy its pages show a "You're in the queue!"
 * waiting room that retries by itself (on one load in four while mapping), hence the long wait
 * for the link.
 */
export default {
  kind: "signup",
  id: "sweetwater-signup",
  name: "Sweetwater",
  startUrl: "https://www.sweetwater.com/auth/signin",
  allowedDomains: ["sweetwater.com"],
  async fill(ctx) {
    await clickLink(ctx.cdp, /^create an account$/i, 90_000);
    await ctx.cdp.waitFor(`${FORM} input[name="user.firstName"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create your account$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
