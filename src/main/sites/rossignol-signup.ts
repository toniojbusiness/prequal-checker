import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Rossignol's US store (ski, snowboard and bike gear), on Salesforce Commerce Cloud: first and last
 * name, email, the password twice, "I agree to the Terms and Conditions", ticked, and an
 * email-list box, unticked if the site ticks it; "Create Account" makes the account. The page's
 * reCAPTCHA is invisible.
 */
export default {
  kind: "signup",
  id: "rossignol-signup",
  name: "Rossignol",
  startUrl: "https://www.rossignol.com/us-en/account/create",
  allowedDomains: ["rossignol.com"],
  platform: "sfcc",
  category: "retail-sports",
  async fill(ctx) {
    const form = "form.registration";
    await ctx.cdp.waitFor(`${form} input#dwfrm_profile_login_passwordconfirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
