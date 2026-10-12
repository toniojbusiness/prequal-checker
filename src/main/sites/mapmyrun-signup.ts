import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * MapMyRun, on its own site: a free account from one form with the first and last name, email, a
 * password, birthday, gender, country and an offers box (unticked). "Sign Up" creates it; MVP is
 * optional, never started.
 */
export default {
  kind: "signup",
  id: "mapmyrun-signup",
  name: "MapMyRun",
  startUrl: "https://www.mapmyrun.com/auth/signup",
  allowedDomains: ["mapmyrun.com"],
  category: "fitness",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
