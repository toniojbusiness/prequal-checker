import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * BrickSeek's own site: its "Create your account" page asks an email and a password, and its
 * "Continue" creates the account and emails a code to confirm the address, which the run reads
 * from Gmail where the user has connected it.
 */
export default {
  kind: "signup",
  id: "brickseek-signup",
  name: "BrickSeek",
  startUrl: "https://brickseek.com/sign-up",
  allowedDomains: ["brickseek.com"],
  emailed: { from: ["brickseek.com"] },
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="emailAddress"]', 30_000);
    // The code step after Continue has no button of its own to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 3 });
  },
} satisfies SignupAdapter;
