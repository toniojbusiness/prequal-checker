import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * 1-800-PetMeds (pet pharmacy and supplies), on Salesforce Commerce Cloud: first and last name,
 * email, an optional phone, the password twice, and email and text boxes (the emails one ticked by
 * the site), unticked; "Create Account" makes the account. No vet or prescription is asked.
 */
export default {
  kind: "signup",
  id: "1800petmeds-signup",
  name: "1-800-PetMeds",
  startUrl: "https://www.1800petmeds.com/register",
  allowedDomains: ["1800petmeds.com"],
  platform: "sfcc",
  category: "pets",
  async fill(ctx) {
    const form = "form:has(#registration-form-password-confirm)";
    await ctx.cdp.waitFor(`${form} input#registration-form-password-confirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
