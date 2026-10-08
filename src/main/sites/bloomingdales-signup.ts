import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Bloomingdale's create-account page is one form (name, email, password, birth month and day,
 * phone) that also enrolls the account in the free Loyallist program. Clicking "Create Account"
 * agrees to the terms: there is no terms box. The email and text sign-ups are left as they are.
 */
export default {
  kind: "signup",
  id: "bloomingdales-signup",
  name: "Bloomingdale's",
  startUrl: "https://www.bloomingdales.com/account/createaccount",
  allowedDomains: ["bloomingdales.com"],
  // One page, so there is never a button to advance with.
  fill: (ctx) => fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 }),
} satisfies SignupAdapter;
