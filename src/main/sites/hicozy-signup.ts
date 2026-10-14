import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** HiCOZY (countertop ice makers), on its own US store: its personal sign-up asks the name, email and password twice, with a newsletter box left unticked and its policy box ticked; "Create an Account" creates the account. */
export default {
  kind: "signup",
  id: "hicozy-signup",
  name: "HiCOZY",
  startUrl: "https://www.hicozy.com/sign-up",
  allowedDomains: ["hicozy.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
