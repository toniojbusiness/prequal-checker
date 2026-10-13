import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Art Supply Depo (art supplies, from Ohio), on its own site: its create page asks the email and the password twice; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "artsupplydepo-signup",
  name: "Art Supply Depo",
  startUrl: "https://www.artsupplydepo.com/c/account/create.php",
  allowedDomains: ["artsupplydepo.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
