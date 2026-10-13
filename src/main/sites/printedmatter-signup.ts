import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Printed Matter's free account (the nonprofit artists' books shop, New York): email, password
 * twice and a username. "Proceed" makes it. An email with an account is answered "has already been
 * taken".
 */
export default {
  kind: "signup",
  id: "printedmatter-signup",
  name: "Printed Matter",
  startUrl: "https://www.printedmatter.org/signup",
  allowedDomains: ["printedmatter.org"],
  category: "retail-print",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^proceed$/i, signUp: true, form: 'form:has(input[type="password"])', existingAccount: /\bhas already been taken\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
