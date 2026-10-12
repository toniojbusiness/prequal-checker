import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * LOOKFANTASTIC's own site (THG Ingenuity, each of its stores with accounts of its own; ships to
 * the US): its create form, drawn by script; "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "lookfantastic-signup",
  name: "LOOKFANTASTIC",
  startUrl: "https://www.lookfantastic.com/account/register",
  allowedDomains: ["lookfantastic.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
