import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * SafetyWing (travel medical insurance for remote workers; the account is free), on its own site:
 * "Create your account to continue" asks the email and a password; "Continue with email" creates
 * the account, agreeing to the terms by the click itself. A code or link it emails is read from
 * Gmail. No plan is ever bought.
 */
export default {
  kind: "signup",
  id: "safetywing-signup",
  name: "SafetyWing",
  startUrl: "https://www.safetywing.com/signup",
  allowedDomains: ["safetywing.com"],
  emailed: { from: ["safetywing.com"] },
  category: "travel",
  async fill(ctx) {
    const form = "form#signup-form";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue with email$/i, signUp: true, form, maxSteps: 3 });
  },
} satisfies SignupAdapter;
