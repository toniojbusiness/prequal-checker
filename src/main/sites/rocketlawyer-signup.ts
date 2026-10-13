import { declineCookies } from "../adapters/kit/cookieBanner";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Rocket Lawyer's free account (its paid plans are optional): "Create your free account to
 * continue" asks the email, then "Continue" leads to the account step with the password and name.
 * Its cookie notice is answered "Reject All".
 */
export default {
  kind: "signup",
  id: "rocketlawyer-signup",
  name: "Rocket Lawyer",
  startUrl: "https://www.rocketlawyer.com/auth/classic/sign-up",
  allowedDomains: ["rocketlawyer.com"],
  category: "services",
  async fill(ctx) {
    await declineCookies(ctx.cdp);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^(create (my |your )?(free )?account|sign up|join|submit)$/i, signUp: true, maxSteps: 3 });
  },
} satisfies SignupAdapter;
