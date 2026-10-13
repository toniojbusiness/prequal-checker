import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The Wooden Wagon (European wooden toys), on its own site: its login page holds the create form (name, email and a password), the form with a first-name box; "Create My Account" creates the account. */
export default {
  kind: "signup",
  id: "thewoodenwagon-signup",
  name: "The Wooden Wagon",
  startUrl: "https://thewoodenwagon.com/logn.html",
  allowedDomains: ["thewoodenwagon.com"],
  category: "retail-kids",
  async fill(ctx) {
    const form = 'form:has(input[type="password"]):has(input[name*="first" i], input[id*="first" i])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
