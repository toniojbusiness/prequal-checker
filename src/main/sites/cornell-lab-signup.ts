import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Cornell Lab of Ornithology, on its own site: "Create a Cornell Lab account" (eBird, Merlin and
 * its citizen-science projects) with the first and last name, a username, a password and the email.
 * "Create account" creates the free account.
 */
export default {
  kind: "signup",
  id: "cornell-lab-signup",
  name: "Cornell Lab of Ornithology (eBird)",
  startUrl: "https://secure.birds.cornell.edu/identity/account/create",
  allowedDomains: ["cornell.edu"],
  category: "education",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
