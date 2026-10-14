import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Woody Candy Company (Oklahoma City), on Odoo: its sign-up page asks the name, email and password twice; "Sign Up" creates the account (not "Use a Passkey"). */
export default {
  kind: "signup",
  id: "woodycandy-signup",
  name: "Woody Candy Company",
  startUrl: "https://www.woodycandy.com/web/signup",
  allowedDomains: ["woodycandy.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
