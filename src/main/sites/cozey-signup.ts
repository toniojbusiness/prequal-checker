import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Cozey (furniture), on its own Auth0 sign-in: "Log in / Sign up" takes the email alone ("We'll send you a 6-digit code. No password needed."); "Continue" sends the code, read from Gmail, which makes the account. */
export default {
  kind: "signup",
  id: "cozey-signup",
  name: "Cozey",
  startUrl: "https://www.cozey.com/en-us/customers/auth/login",
  allowedDomains: ["cozey.com"],
  emailed: { from: ["cozey.com"] },
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="email"], input[name*="email" i]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 3 });
  },
} satisfies SignupAdapter;
