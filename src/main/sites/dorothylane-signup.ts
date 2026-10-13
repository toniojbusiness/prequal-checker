import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Dorothy Lane Market (Dayton, Ohio), its own store: its create-account page asks an email, name
 * and a password twice; "Create account" creates the account and opens its sign-in page. Its
 * offers box is left unticked. An email that has an account gets "Failed to create account,
 * there's already a DLM account with your email".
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
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, existingAccount: /\balready a dlm account\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
