import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * TGW (The Golf Warehouse)'s own site: its registration form, drawn by script, with a password
 * twice; "Create My Account" makes it.
 */
export default {
  kind: "signup",
  id: "tgw-signup",
  name: "TGW (The Golf Warehouse)",
  startUrl: "https://www.tgw.com/account/accountregistration",
  allowedDomains: ["tgw.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
