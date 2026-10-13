import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Wolfgang's Steakhouse's free account: first and last name, email and password twice, with its
 * required Terms of Service box ticked. "Register" makes it.
 */
export default {
  kind: "signup",
  id: "wolfgangs-signup",
  name: "Wolfgang's Steakhouse",
  startUrl: "https://wolfgangssteakhouse.net/register",
  allowedDomains: ["wolfgangssteakhouse.net"],
  category: "dining",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
