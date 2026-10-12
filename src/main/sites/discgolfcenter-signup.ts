import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Disc Golf Center's own site: its create form beside the sign-in form (email, password twice and
 * an over-13 box); "Create" makes the account.
 */
export default {
  kind: "signup",
  id: "discgolfcenter-signup",
  name: "Disc Golf Center",
  startUrl: "https://www.discgolfcenter.com/user_LogIn.php",
  allowedDomains: ["discgolfcenter.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#form_createPassword1', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create$/i, signUp: true, form: 'form:has(input#form_createPassword1)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
