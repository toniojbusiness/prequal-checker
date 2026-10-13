import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Clearwater Marine Aquarium, on its ticketing site (the same one as the Greater Cleveland
 * Aquarium's): its log-in page has a create form beside the log-in form (never filled), with the
 * first and last name, an optional phone, the email and the password twice (the customer code left
 * empty). "Create an account" makes the free ticketing account.
 */
export default {
  kind: "signup",
  id: "cmaquarium-signup",
  name: "Clearwater Marine Aquarium",
  startUrl: "https://visit.cmaquarium.org/#/login",
  allowedDomains: ["cmaquarium.org"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form: "form:has(input[name=\"firstName\"])", maxSteps: 2 });
  },
} satisfies SignupAdapter;
