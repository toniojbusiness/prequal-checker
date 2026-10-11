import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Borsheims' own Miva store: email, password twice, then the shipping name, email, phone and
 * address; "Save" makes the account.
 */
export default {
  kind: "signup",
  id: "borsheims-signup",
  name: "Borsheims",
  startUrl: "https://www.borsheims.com/customer-create.html",
  allowedDomains: ["borsheims.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#js-acad-form input#l-Customer_VerifyPassword', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^save$/i, signUp: true, form: 'form#js-acad-form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
