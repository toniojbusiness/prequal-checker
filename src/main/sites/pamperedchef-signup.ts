import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Pampered Chef (kitchen tools), on its own site: its register page asks the name, email twice, password twice and an optional cell phone (left empty), with a required terms box, ticked; "Next" sends a verification code, read from Gmail, and its "Verify" finishes the account. */
export default {
  kind: "signup",
  id: "pamperedchef-signup",
  name: "Pampered Chef",
  startUrl: "https://www.pamperedchef.com/register",
  allowedDomains: ["pamperedchef.com"],
  // Seen in a test run: "Next" leads to a verification code, expected by email and read from Gmail.
  emailed: { from: ["pamperedchef.com"] },
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    return fillSteps(ctx, { next: /^next$/i, submit: /^(verify|confirm|create( an| my)? account|finish|done|submit|skip)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
