import { choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its favorite location is required (though its label does not say so) and it has no Nevada
 * restaurant: a preference, answered with the nearest, a Phoenix one.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "favoriteLocation", ask: [/\bfavorite location\b/], controls: ["select"], answer: () => choice(/\bphoenix\b/i) },
];

/**
 * Torchy's Rewards, Torchy's Tacos' free rewards account: first and last name, email, phone,
 * birthday and password twice, with its email and text boxes left unticked. "Sign Up" makes it.
 */
export default {
  kind: "signup",
  id: "torchys-signup",
  name: "Torchy's Tacos (Torchy's Rewards)",
  startUrl: "https://www.torchystacos.com/register",
  allowedDomains: ["torchystacos.com"],
  category: "dining",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[type="password"])', questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
