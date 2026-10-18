import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Boulevard Catering (a cafe and caterer, McLean, Virginia), on its own site: its register page
 * asks the name, email and the password twice; "Register" makes the online-ordering account.
 */
export default {
  kind: "signup",
  id: "boulevard-catering-signup",
  name: "Boulevard Catering",
  startUrl: "https://www.blvdcafecatering.com/register",
  allowedDomains: ["blvdcafecatering.com"],
  category: "dining",
  async fill(ctx) {
    const form = "form#register-form";
    await ctx.cdp.waitFor(`${form} input#password_confirmation`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
