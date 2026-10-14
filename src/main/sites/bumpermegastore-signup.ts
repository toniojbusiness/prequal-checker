import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Bumper Megastore (truck and Jeep bumpers), on its own nopCommerce store: /register asks first
 * and last name, the email, a company (left empty) and the password twice, with a newsletter box
 * left unticked; "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "bumpermegastore-signup",
  name: "Bumper Megastore",
  startUrl: "https://www.bumpermegastore.com/register",
  allowedDomains: ["bumpermegastore.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form:has(#register-button)";
    await ctx.cdp.waitFor(`${form} input#ConfirmPassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
