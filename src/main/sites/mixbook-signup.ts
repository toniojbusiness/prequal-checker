import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Mixbook's own site: full name, email, password and a box; "Create your account" makes it. */
export default {
  kind: "signup",
  id: "mixbook-signup",
  name: "Mixbook",
  startUrl: "https://www.mixbook.com/account/signup",
  allowedDomains: ["mixbook.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form.components-auth-signUpPanel input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create your account$/i, signUp: true, form: 'form.components-auth-signUpPanel', maxSteps: 2 });
  },
} satisfies SignupAdapter;
