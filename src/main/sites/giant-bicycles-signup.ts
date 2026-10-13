import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Giant Bicycles (US store), on its own site: a title, first and last name, street, ZIP, city,
 * state, phone, email, birth date, the password twice and a newsletter box, unticked if the site
 * ticks it; "Save" makes the account. Its password boxes are marked as saved ones, so they are named
 * (StepRules.newPassword).
 */
export default {
  kind: "signup",
  id: "giant-bicycles-signup",
  name: "Giant Bicycles",
  startUrl: "https://www.giant-bicycles.com/customer/account/create",
  allowedDomains: ["giant-bicycles.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form#ContactInfo";
    await ctx.cdp.waitFor(`${form} input#Order_PasswordConfirmed`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^save$/i, signUp: true, form, newPassword: `${form} input#Order_Password`, maxSteps: 2 });
  },
} satisfies SignupAdapter;
