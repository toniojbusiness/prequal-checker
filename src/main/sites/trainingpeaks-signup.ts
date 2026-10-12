import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * TrainingPeaks (athlete training logs), on its own site: a free athlete account from one form with
 * name, email, primary sport, gender, a username, the password and birthday. "Sign Up" creates it;
 * the 14-day premium trial it offers needs no card.
 */
export default {
  kind: "signup",
  id: "trainingpeaks-signup",
  name: "TrainingPeaks",
  startUrl: "https://home.trainingpeaks.com/signup",
  allowedDomains: ["trainingpeaks.com"],
  category: "fitness",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
