import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * CRKT's own site: its register form, drawn by script, with a password twice; "Register" makes the
 * account.
 */
export default {
  kind: "signup",
  id: "crkt-signup",
  name: "CRKT",
  startUrl: "https://www.crkt.com/register",
  allowedDomains: ["crkt.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
