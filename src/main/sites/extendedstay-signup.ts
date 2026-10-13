import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Extended Stay America's Extended Perks page holds a sign-in form and a create-profile form (the
 * one filled): email, password, first and last name, address, ZIP, country and phone, with an
 * optional company, birth month and day and room preferences. "Create Profile" makes the free
 * rewards account.
 */
export default {
  kind: "signup",
  id: "extendedstay-signup",
  name: "Extended Stay America (Extended Perks)",
  startUrl: "https://www.extendedstayamerica.com/extended-perks/index",
  allowedDomains: ["extendedstayamerica.com"],
  category: "travel",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create profile$/i, signUp: true, form: "form:has(input[name*=\"irst\" i])", maxSteps: 2 });
  },
} satisfies SignupAdapter;
