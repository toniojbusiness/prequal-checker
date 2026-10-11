import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Avis Preferred's own enrollment (Avis Budget Group; Budget Fastbreak and Payless are separate
 * programs): its form is drawn by script, with a password; its join button makes the free
 * membership.
 */
export default {
  kind: "signup",
  id: "avis-signup",
  name: "Avis Preferred",
  startUrl: "https://www.avis.com/en/avis-preferred/enrollment",
  allowedDomains: ["avis.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^(join|enroll|join now|enroll now|create account)$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
