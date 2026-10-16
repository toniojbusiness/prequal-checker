import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Hcareers, the hotel and restaurant job board, on its own Rails site: "Log in or create an
 * account" asks the email first ("Continue"); a new email then gets the create-account step, whose
 * button creates the free job-seeker account.
 */
export default {
  kind: "signup",
  id: "hcareers-signup",
  name: "Hcareers",
  startUrl: "https://www.hcareers.com/members/login",
  allowedDomains: ["hcareers.com"],
  category: "services",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="person[email]"]', 30_000);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^(create (my |an )?account|sign up|register|join( now)?)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
