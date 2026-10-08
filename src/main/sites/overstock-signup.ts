import { fillSteps } from "../stepFiller";
import type { SignupAdapter } from "../types";

/**
 * Overstock's login page shows "Create Account" (email and password) beside "Sign In"; the run
 * fills only the create form. Creating the account agrees to the terms by the click itself.
 */
export const overstock: SignupAdapter = {
  kind: "signup",
  id: "overstock-signup",
  name: "Overstock",
  startUrl: "https://www.overstock.com/login",
  allowedDomains: ["overstock.com"],
  fill: (ctx) => fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 }),
};
