import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Kathy Kuo Home (luxury furniture and lighting), on its own site: its register page asks the name, email and password twice, with a new-arrivals box left unticked; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "kathykuohome-signup",
  name: "Kathy Kuo Home",
  startUrl: "https://www.kathykuohome.com/register",
  allowedDomains: ["kathykuohome.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
