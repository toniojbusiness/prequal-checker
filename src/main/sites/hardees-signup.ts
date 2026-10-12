import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Hardee's ordering site (CKE, as Carl's Jr.'s): its sign-up form, drawn by script, with a password
 * twice; its sign-up button makes the account. Its Facebook button is never clicked.
 */
export default {
  kind: "signup",
  id: "hardees-signup",
  name: "Hardee's",
  startUrl: "https://order.hardees.com/account/signup",
  allowedDomains: ["hardees.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^(sign up|create account|create my account|join)$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
