import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Theo Grace (personalized jewelry), on its own site: its account page's "Create Account" opens the create form (name, email and a password, its privacy box ticked and its offers box left unticked); its own "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "theograce-signup",
  name: "Theo Grace",
  startUrl: "https://www.theograce.com/my-account",
  allowedDomains: ["theograce.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    await clickButton(ctx.cdp, /^create account$/i);
    const form = 'form:has(input[type="password"]):has(input[name*="first" i], input[id*="first" i])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
