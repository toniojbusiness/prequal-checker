import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Abuelo's (Mi Abuelo's Rewards), on its own site: a rewards enrollment, no password. Its rewards
 * sign-up page (/rewards/signup) asks for the first and last name, email, an optional phone, birth
 * month and day, ZIP, a favorite location (none is in Nevada, so the run picks any) and opt-in
 * boxes (unticked). "Join Mi Abuelo's Rewards" enrolls; a confirmation comes by email.
 */
export default {
  kind: "signup",
  id: "abuelos-signup",
  name: "Abuelo's",
  startUrl: "https://www.abuelos.com/rewards/signup",
  allowedDomains: ["abuelos.com"],
  category: "dining",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^join mi abuelo.s rewards$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
