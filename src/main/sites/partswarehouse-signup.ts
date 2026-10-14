import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** PartsWarehouse (appliance parts), on its own site: its register page asks the name, email and a password, with a required terms box, ticked; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "partswarehouse-signup",
  name: "PartsWarehouse",
  startUrl: "https://www.partswarehouse.com/account/register",
  allowedDomains: ["partswarehouse.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
