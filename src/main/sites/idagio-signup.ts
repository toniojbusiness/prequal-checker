import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * IDAGIO (classical music), on its own site: a free account from the email, the password twice and
 * analytics and marketing boxes (unticked). "Create Account" creates it; premium is optional, never
 * started.
 */
export default {
  kind: "signup",
  id: "idagio-signup",
  name: "IDAGIO",
  startUrl: "https://app.idagio.com/join",
  allowedDomains: ["idagio.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
