import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** SEBO America (vacuum cleaners), on its own US store: its register page asks the email and the password twice, with an email opt-in box left unticked; "Register" creates the account. */
export default {
  kind: "signup",
  id: "sebo-signup",
  name: "SEBO America",
  startUrl: "https://sebo.us/register",
  allowedDomains: ["sebo.us"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
