import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * DeviantArt, on its own site: "Join DeviantArt" takes the email and a password (6 or more with a
 * number or symbol; "Continue with Email"), then the username and birthday step. A free account.
 */
export default {
  kind: "signup",
  id: "deviantart-signup",
  name: "DeviantArt",
  startUrl: "https://www.deviantart.com/join",
  allowedDomains: ["deviantart.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /continue with email/i, submit: /^(join|sign up|create account|continue|finish)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
