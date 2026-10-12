import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The StoryGraph (reading tracker), on its own site: one form with the email twice, a username, the
 * password twice and two optional newsletter boxes (unticked). "Sign up" creates the free account.
 */
export default {
  kind: "signup",
  id: "thestorygraph-signup",
  name: "The StoryGraph",
  startUrl: "https://app.thestorygraph.com/users/sign_up",
  allowedDomains: ["thestorygraph.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
