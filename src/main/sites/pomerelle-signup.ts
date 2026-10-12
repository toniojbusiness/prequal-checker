import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Pomerelle Mountain Resort's e-store (the platform Mt. Shasta Ski Park's is on): "Create an
 * Account" with the email, first and last name, date of birth, phone, a password and an updates box
 * (unticked). "Register" creates the free webstore account.
 */
export default {
  kind: "signup",
  id: "pomerelle-signup",
  name: "Pomerelle Mountain Resort",
  startUrl: "https://estore.pomerelle.com/register",
  allowedDomains: ["pomerelle.com"],
  category: "travel",
  platform: "ski-estore",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
