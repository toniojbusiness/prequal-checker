import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Trust & Will (online wills and trusts; the account is free, documents are paid), on its own
 * site: "Create Your Account" asks the email and a password; "Continue" creates the account, and
 * the run stops there, before the first estate-planning question or any payment page.
 */
export default {
  kind: "signup",
  id: "trustandwill-signup",
  name: "Trust & Will",
  startUrl: "https://app.trustandwill.com/signup?productType=will",
  allowedDomains: ["trustandwill.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
