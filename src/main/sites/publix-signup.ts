import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Publix's account is a Club Publix membership, the store's free loyalty program, made on one
 * page ("Join Club Publix"): first and last name, ZIP code, email, phone number and a password,
 * all required. "Join now" creates it, and its wording enrolls the user in promotional mail with
 * no box to refuse it: "By clicking "Join now", I certify that I agree to the Terms of Use ... and
 * agree that Publix may provide me with general promotional and marketing materials, via email
 * or physical mail". The site then verifies the phone in a "Verify your number" dialog (a text or
 * a call, then a 6-digit code), which goes to the user. An email that already has an account
 * gets "There is already an account with this email address" from the site after "Join now",
 * a phone that does "An account with this phone number already exists".
 */
export default {
  kind: "signup",
  id: "publix-signup",
  name: "Publix",
  startUrl: "https://www.publix.com/myaccount/register",
  allowedDomains: ["publix.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="EmailAddress"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^join now$/i,
      signUp: true,
      maxSteps: 2,
      blockers: [{ text: /\bverify your number\b/i, what: "a check of your phone number (a texted or called code)" }],
    });
  },
} satisfies SignupAdapter;
