import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Cool Frames (designer eyewear), on its own site: its register address opens its rewards page's sign-up modal (name, email, a password, a gender choice and optional birth date lists); "Sign Up" creates the account. */
export default {
  kind: "signup",
  id: "coolframes-signup",
  name: "Cool Frames",
  startUrl: "https://www.coolframes.com/register",
  allowedDomains: ["coolframes.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
