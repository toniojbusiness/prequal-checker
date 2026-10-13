import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Awara Sleep (latex hybrid mattresses), on its own site: its login page takes the email alone; "Continue" sends a login code, read from Gmail, which makes the account. */
export default {
  kind: "signup",
  id: "awarasleep-signup",
  name: "Awara Sleep",
  startUrl: "https://www.awarasleep.com/login",
  allowedDomains: ["awarasleep.com"],
  emailed: { from: ["awarasleep.com"] },
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="email"], input[name*="email" i]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 3 });
  },
} satisfies SignupAdapter;
