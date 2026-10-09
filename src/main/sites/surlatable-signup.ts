import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Sur La Table's sign-in page links "CREATE ACCOUNT" to its own page: first and last name,
 * email, a pre-ticked "Sign up for emails to receive a special offer" box (left as it is) and a
 * password of at least 6 characters with a letter and a number, ending in "CREATE ACCOUNT",
 * whose click agrees to the Terms and Conditions. The site checks the click with an invisible
 * reCAPTCHA and, when that isn't enough, shows a reCAPTCHA checkbox under the button that sends
 * the form itself once ticked; it goes to the user. An email that already has an account gets
 * "You already have an account with this email." The sign-in page showed Cloudflare's human
 * check on most loads while mapping; this page never did, so the run starts here.
 */
export default {
  kind: "signup",
  id: "surlatable-signup",
  name: "Sur La Table",
  startUrl: "https://www.surlatable.com/account/registration",
  allowedDomains: ["surlatable.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form[data-testid="account-registration-form"] input[name="firstName"]', 30_000);
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form: 'form[data-testid="account-registration-form"]',
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
