import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * deBrand Fine Chocolates (chocolatier, Fort Wayne, Indiana), on Craft CMS. Its register page holds
 * one form: full name, email and the password twice; "Register" makes the account and opens its
 * log-in page. A known email gets "Email "..." has already been taken."
 */
export default {
  kind: "signup",
  id: "debrand-signup",
  name: "deBrand Fine Chocolates",
  startUrl: "https://www.debrand.com/account/register",
  allowedDomains: ["debrand.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form#create-account-form";
    await ctx.cdp.waitFor(`${form} input[name="confirmPassword"]`, 30_000);
    return fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^register$/i,
      signUp: true,
      form,
      existingAccount: /\bhas already been taken\b/i,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
