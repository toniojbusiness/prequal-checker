import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Mpix, on its own account host, login.mpix.com. Its registration page is one form: first and
 * last name, email twice and the password twice. "Sign Up" creates the account.
 */
export default {
  kind: "signup",
  id: "mpix-signup",
  name: "Mpix",
  startUrl: "https://login.mpix.com/registration",
  allowedDomains: ["mpix.com"],
  async fill(ctx) {
    const form = "form#registrationForm";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
