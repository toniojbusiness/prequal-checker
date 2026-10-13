import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Cajun Grocer (Louisiana foods), on its own site: its register view asks the name, email, phone and a password, with a specials box left unticked; "Join" creates the account. */
export default {
  kind: "signup",
  id: "cajungrocer-signup",
  name: "Cajun Grocer",
  startUrl: "https://www.cajungrocer.com/account?view=register",
  allowedDomains: ["cajungrocer.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
