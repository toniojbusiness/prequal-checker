import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * EnergySage's free account (the solar and home energy quotes marketplace; no quote is asked for):
 * first and last name, email and password, with its terms box ticked. "Submit" makes it.
 */
export default {
  kind: "signup",
  id: "energysage-signup",
  name: "EnergySage",
  startUrl: "https://accounts.energysage.com/register",
  allowedDomains: ["energysage.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form: 'form:has(input[type="password"])', existingAccount: /\buser with email .{1,80} already exists\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
