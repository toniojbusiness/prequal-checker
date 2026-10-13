import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Stonefruit (eclectic jewelry), on its own site: its sign-up page asks the name, email and password twice, with an optional phone left empty and an email-list box left unticked; "Create an Account" creates the account. */
export default {
  kind: "signup",
  id: "stonefruit-signup",
  name: "Stonefruit",
  startUrl: "https://stonefruit.com/sign-up",
  allowedDomains: ["stonefruit.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
