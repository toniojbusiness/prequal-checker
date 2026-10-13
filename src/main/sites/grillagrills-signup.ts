import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Grilla Grills (pellet grills and smokers), on its own site: its registration page takes first and
 * last name, email, one password and an emails box, unticked if the site ticks it; "Create Account"
 * makes the account.
 */
export default {
  kind: "signup",
  id: "grillagrills-signup",
  name: "Grilla Grills",
  startUrl: "https://www.grillagrills.com/registration",
  allowedDomains: ["grillagrills.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input#password):has(input#firstName)';
    await ctx.cdp.waitFor(`${form} input#password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
