import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * San Francisco Opera's free patron profile: email, password twice, first and last name, phone and
 * address, its second address line left empty and its donor, giving and ticket-offer boxes
 * unticked. "Create Profile" makes it.
 */
export default {
  kind: "signup",
  id: "sfopera-signup",
  name: "San Francisco Opera",
  startUrl: "https://www.sfopera.com/account/register",
  allowedDomains: ["sfopera.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create profile$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
