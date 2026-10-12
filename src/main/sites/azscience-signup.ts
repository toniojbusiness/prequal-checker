import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Arizona Science Center, on its own site: one form with the first and last name, email, telephone,
 * a consent box (unticked), the password twice, country, street, city, state and ZIP. "CREATE MY
 * ACCOUNT" creates the free ticketing account (membership is optional, never started).
 */
export default {
  kind: "signup",
  id: "azscience-signup",
  name: "Arizona Science Center",
  startUrl: "https://www.azscience.org/register/",
  allowedDomains: ["azscience.org"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
