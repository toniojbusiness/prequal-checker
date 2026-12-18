import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Ode à la Rose (flower delivery), on its own site: its create page holds email, password, name, a required terms box (ticked) and an offers box (left unticked); "Register" creates the account. */
export default {
  kind: "signup",
  id: "odealarose-signup",
  name: "Ode à la Rose",
  startUrl: "https://www.odealarose.com/register",
  allowedDomains: ["odealarose.com"],
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
