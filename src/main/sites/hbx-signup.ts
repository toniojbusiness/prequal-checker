import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** HBX (Hypebeast's streetwear store), on its own site: its register page asks the email and the password twice; "Sign Up" creates the account. */
export default {
  kind: "signup",
  id: "hbx-signup",
  name: "HBX",
  startUrl: "https://hbx.com/register",
  allowedDomains: ["hbx.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
