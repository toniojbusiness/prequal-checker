import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * California State Railroad Museum (its foundation's store, a cooperating organization with State
 * Parks), on its own site: "Store Account Registration" with a username, the email and a password.
 * "SUBMIT" creates the free store account.
 */
export default {
  kind: "signup",
  id: "csrm-signup",
  name: "California State Railroad Museum",
  startUrl: "https://www.californiarailroad.museum/register",
  allowedDomains: ["californiarailroad.museum"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /user ?name|e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
