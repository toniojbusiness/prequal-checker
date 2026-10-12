import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Proctor Silex's own site (Hamilton Beach Brands): names, address, phone, email, password twice
 * and an offers box, unticked; "Complete My Registration" makes the account.
 */
export default {
  kind: "signup",
  id: "proctorsilex-signup",
  name: "Proctor Silex",
  startUrl: "https://www.proctorsilex.com/register",
  allowedDomains: ["proctorsilex.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#register input#password2', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^complete my registration$/i, signUp: true, form: 'form#register', maxSteps: 2 });
  },
} satisfies SignupAdapter;
