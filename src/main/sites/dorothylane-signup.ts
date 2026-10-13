import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Dorothy Lane Market (Dayton, Ohio), its own store: its create-account page asks an email, name
 * and a password twice; "Create account" creates the account. Its offers box is left unticked.
 */
export default {
  kind: "signup",
  id: "dorothylane-signup",
  name: "Dorothy Lane Market",
  startUrl: "https://www.dorothylane.com/create-account",
  allowedDomains: ["dorothylane.com"],
  category: "retail-food",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="cpassword"]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
