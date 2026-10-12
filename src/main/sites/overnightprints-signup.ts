import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Overnight Prints' own sign-in site: email, password twice, first and last name and a marketing
 * box, unticked; "Create An Account" makes it.
 */
export default {
  kind: "signup",
  id: "overnightprints-signup",
  name: "Overnight Prints",
  startUrl: "https://connect.overnightprints.com/en/register",
  allowedDomains: ["overnightprints.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form[name="registration_form"] input#registration_form_plainPassword_second', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form: 'form[name="registration_form"]', maxSteps: 2 });
  },
} satisfies SignupAdapter;
