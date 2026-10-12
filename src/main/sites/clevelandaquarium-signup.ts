import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Greater Cleveland Aquarium, on its ticketing site: its log-in page has "CREATE AN ACCOUNT" beside
 * the log-in form (never filled), with the first and last name, an optional phone and address, the
 * email and the password twice (the customer code left empty). Its button creates the free
 * ticketing account.
 */
export default {
  kind: "signup",
  id: "clevelandaquarium-signup",
  name: "Greater Cleveland Aquarium",
  startUrl: "https://secure.greaterclevelandaquarium.com/#/login",
  allowedDomains: ["greaterclevelandaquarium.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form: "form:has(input[name=\"firstName\"]), form:has(#firstName)", maxSteps: 2 });
  },
} satisfies SignupAdapter;
