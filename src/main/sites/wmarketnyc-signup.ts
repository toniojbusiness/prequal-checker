import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** W Market NYC's own loyalty site: email and password twice, then "Continue" to the next step. */
export default {
  kind: "signup",
  id: "wmarketnyc-signup",
  name: "W Market NYC",
  startUrl: "https://loyalty.wmarketnyc.com/auth?tab=signup",
  allowedDomains: ["wmarketnyc.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirmPassword"]', 30_000);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^(create account|sign up|join)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
