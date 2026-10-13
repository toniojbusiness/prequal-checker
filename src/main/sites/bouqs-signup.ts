import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The Bouqs Co. (flower delivery), on its own site: its log-in page's create section takes email and one password; "Create an Account" makes the account. */
export default {
  kind: "signup",
  id: "bouqs-signup",
  name: "The Bouqs Co.",
  startUrl: "https://bouqs.com/login?show_section=create",
  allowedDomains: ["bouqs.com"],
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
