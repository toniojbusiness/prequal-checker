import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Paramount Sew & Vac's own site: email and password twice, with an invisible reCAPTCHA (no box);
 * "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "paramount-sew-vac-signup",
  name: "Paramount Sew & Vac",
  startUrl: "https://www.paramount-sew-vac.com/c/account/create.php",
  allowedDomains: ["paramount-sew-vac.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#create-account-form input#password2', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form#create-account-form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
