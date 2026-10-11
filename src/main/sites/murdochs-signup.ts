import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Murdoch's Ranch & Home Supply's own site: its create form, drawn by script, with a full address
 * and a password; "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "murdochs-signup",
  name: "Murdoch's Ranch & Home Supply",
  startUrl: "https://www.murdochs.com/account/create-account/",
  allowedDomains: ["murdochs.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
