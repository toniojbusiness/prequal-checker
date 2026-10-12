import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Verge, on Vox Media's account (one account for Vox, Eater, Polygon and Vulture): "Sign in or
 * create an account" takes the email first ("Continue with email"), then a code it emails, which
 * Gmail types. A free account.
 */
export default {
  kind: "signup",
  id: "theverge-signup",
  name: "The Verge (Vox Media account)",
  startUrl: "https://www.theverge.com/auth/login",
  allowedDomains: ["theverge.com", "voxmedia.com"],
  category: "entertainment",
  emailed: { from: ["theverge.com", "voxmedia.com"] },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue with email$/i, submit: /^(create account|sign up|continue|finish)$/i, signUp: true, maxSteps: 5 });
  },
} satisfies SignupAdapter;
