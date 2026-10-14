import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * SharpTruck (truck bed covers, steps and accessories), on its own nopCommerce store: /register
 * asks first and last name, the email, a company (left empty) and the password twice, with a
 * newsletter box left unticked and a hidden anti-spam box never filled; its "Create Account"
 * creates the account.
 */
export default {
  kind: "signup",
  id: "sharptruck-signup",
  name: "SharpTruck",
  startUrl: "https://www.sharptruck.com/register",
  allowedDomains: ["sharptruck.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form:has(#register-button)";
    await ctx.cdp.waitFor(`${form} input#ConfirmPassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
