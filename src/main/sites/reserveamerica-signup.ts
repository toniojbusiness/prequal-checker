import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ReserveAmerica's free camper account (Aspira's, used by many state parks): its sign-in page's
 * "Create a New Account" asks name, email twice, password (with a symbol), phone and address, with
 * its text and promotions boxes left unticked. "Continue" makes it, and its "Confirm Email" page
 * asks for the link it emails, which the run opens. The sign-in form beside it is never filled.
 * An email with an account is answered "Error Code: 1018: The user ... already exists."
 */
export default {
  kind: "signup",
  id: "reserveamerica-signup",
  name: "ReserveAmerica",
  startUrl: "https://www.reserveamerica.com/signup",
  allowedDomains: ["reserveamerica.com"],
  category: "travel",
  emailed: { from: ["reserveamerica.com"], link: "reserveamerica.com" },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form: 'form:has(input[type="password"]):has(input[name*="ast" i])', existingAccount: /\berror code: 1018\b|\bthe user .{1,80} already exists\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
