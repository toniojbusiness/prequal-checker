import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickLink } from "../adapters/kit/links";

/** The create-account form, one of several the log-in page carries hidden (log in, reset password, ...). */
const FORM = "form.register-form";

/**
 * Atom Tickets' log-in page links "Don't have an Atom account? Sign up" to "Join for Free", whose
 * "Continue with Email" opens the create form ("Just a Few Details"): first and last name, email
 * twice and a password of at least 8 characters, then a reCAPTCHA checkbox, ending in "Sign Up",
 * greyed out until the form is complete. The user ticks the CAPTCHA (captchaAtSubmit) before the
 * run clicks "Sign Up". "Join for Free" says continuing agrees to the Terms of Use and Privacy
 * Policy; there is no terms box. A new account is told to log in afterwards. The log-in page
 * carries its own reCAPTCHA too, never ticked. Mapped with --explore and the page's script.
 */
export default {
  kind: "signup",
  id: "atomtickets-signup",
  name: "Atom Tickets",
  startUrl: "https://www.atomtickets.com/login#/account/login",
  allowedDomains: ["atomtickets.com"],
  captchaAtSubmit: true,
  async fill(ctx) {
    await clickLink(ctx.cdp, /^sign up$/i, 30_000);
    await clickButton(ctx.cdp, /^continue with email$/i);
    await ctx.cdp.waitFor(`${FORM} input[name="firstName"]`, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
