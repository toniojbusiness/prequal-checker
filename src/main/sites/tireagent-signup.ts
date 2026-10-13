import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Tire Agent (tires and wheels), on Spree: its sign-up page asks the email and the password twice; "Create" creates the account. */
export default {
  kind: "signup",
  id: "tireagent-signup",
  name: "Tire Agent",
  startUrl: "https://www.tireagent.com/signup",
  allowedDomains: ["tireagent.com"],
  category: "retail-general",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
