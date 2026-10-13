import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Louis Poulsen (designer lighting), on its own US store: its create page asks the email, name, country and password twice, with a required consent box (ticked) and a marketing consent (left unticked); "Create an Account" creates the account. */
export default {
  kind: "signup",
  id: "louispoulsen-signup",
  name: "Louis Poulsen",
  startUrl: "https://www.louispoulsen.com/en-us/create-account",
  allowedDomains: ["louispoulsen.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
