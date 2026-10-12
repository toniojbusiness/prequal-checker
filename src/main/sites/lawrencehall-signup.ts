import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Lawrence Hall of Science (UC Berkeley), on its own store: "Create New Account" with the email
 * twice, a username twice, the password twice, first and last name, an optional company, telephone
 * and the billing address. "Submit" creates the free store and ticket account.
 */
export default {
  kind: "signup",
  id: "lawrencehall-signup",
  name: "Lawrence Hall of Science (UC Berkeley)",
  startUrl: "https://store.lawrencehallofscience.org/AccountCreate",
  allowedDomains: ["lawrencehallofscience.org"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
