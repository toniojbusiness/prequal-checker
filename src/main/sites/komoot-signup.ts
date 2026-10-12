import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * komoot (route planning), on its own site: "Sign up or log in" takes the email first ("Continue
 * with email"), then a new email gets the name and password step, whose button creates the free
 * account (maps are an optional paid add-on).
 */
export default {
  kind: "signup",
  id: "komoot-signup",
  name: "komoot",
  startUrl: "https://www.komoot.com/signin",
  allowedDomains: ["komoot.com"],
  category: "fitness",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue with email$/i, submit: /^(sign up|create account|continue|create my account)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
