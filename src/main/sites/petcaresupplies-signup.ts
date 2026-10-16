import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * PetCareSupplies.com (pet supplies and pet health products), on its own ASP.NET site: the login
 * page's "Sign Up" form (posting to customer_register.aspx, beside the sign-in form, never
 * filled) asks the first and last name, email, the password twice and a phone number, which it
 * requires; "Sign Up" creates the account.
 */
export default {
  kind: "signup",
  id: "petcaresupplies-signup",
  name: "PetCareSupplies.com",
  startUrl: "https://www.petcaresupplies.com/account/customer_login.aspx",
  allowedDomains: ["petcaresupplies.com"],
  category: "pets",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="Confirm_Password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
