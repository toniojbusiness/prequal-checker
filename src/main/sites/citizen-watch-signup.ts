import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form:has(#password-input)";

/**
 * Citizen Watch, its own US store: its sign-in page's "Create Account" opens its registration page (first and last
 * name, email, password; the password box is marked as a saved one, beside the name boxes);
 * "Create Account" creates the account. Its CITIZEN emails box is left unticked.
 */
export default {
  kind: "signup",
  id: "citizen-watch-signup",
  name: "Citizen Watch",
  startUrl: "https://www.citizenwatch.com/us/en/login",
  allowedDomains: ["citizenwatch.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="loginPassword"], input[type="password"]', 30_000);
    await clickButton(ctx.cdp, /^create account$/i);
    await ctx.cdp.waitFor("#password-input", 20_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
