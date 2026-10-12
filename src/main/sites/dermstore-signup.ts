import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Dermstore's own site (THG Ingenuity, each of its stores with accounts of its own): its create
 * form, drawn by script; "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "dermstore-signup",
  name: "Dermstore",
  startUrl: "https://www.dermstore.com/account/register",
  allowedDomains: ["dermstore.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
