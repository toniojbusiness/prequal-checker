import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * JCPenney's create-account page is one form (name, phone, email, password) that also enrolls
 * the account in the free JCPenney Rewards program. Clicking "Create Account" agrees to the
 * terms: there is no terms box.
 */
export default {
  kind: "signup",
  id: "jcpenney-signup",
  name: "JCPenney",
  startUrl: "https://www.jcpenney.com/createaccount",
  allowedDomains: ["jcpenney.com"],
  // One page, so there is never a button to advance with.
  fill: (ctx) => fillSteps(ctx, { next: /(?!)/, submit: /^create\s+account$/i, signUp: true, maxSteps: 2 }),
} satisfies SignupAdapter;
