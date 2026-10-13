import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Jewlr (personalized jewelry), on its own site: its sign-up page asks the email and a password, with a VIP-list box left unticked; "Create My Account" creates the account. */
export default {
  kind: "signup",
  id: "jewlr-signup",
  name: "Jewlr",
  startUrl: "https://www.jewlr.com/signup",
  allowedDomains: ["jewlr.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
