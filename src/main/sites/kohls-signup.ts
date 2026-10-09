import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Kohl's "Join Kohl's Rewards" page is one form: email, mobile number, first and last name,
 * birthday, password twice, a "stay signed in" box, and a reCAPTCHA checkbox. The run fills the
 * rest and the user ticks the CAPTCHA (captchaAtSubmit) before the run clicks "Create Account",
 * which creates the account and enrolls it in the free Kohl's Rewards program, agreeing to its
 * terms by the click itself. A test run stops there. The sign-in page's email-first "Continue"
 * leads here for a new email, but in an earlier attempt its email lookup refused the embedded
 * browser (403), so the run starts on this page instead.
 */
export default {
  kind: "signup",
  id: "kohls-signup",
  name: "Kohl's",
  startUrl: "https://www.kohls.com/myaccount/createaccount.jsp",
  allowedDomains: ["kohls.com"],
  captchaAtSubmit: true,
  async fill(ctx) {
    // The create button can show before the boxes do.
    await ctx.cdp.waitFor('form input[name="cpw"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has([name="cpw"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
