import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** RecipeLand (the recipe site and recipe box), on its own Rails site: "Sign up, it's free!" asks the email and the password twice; "Register" creates the account, and the confirmation link it emails is opened from Gmail. */
export default {
  kind: "signup",
  id: "recipeland-signup",
  name: "RecipeLand",
  startUrl: "https://recipeland.com/signup",
  allowedDomains: ["recipeland.com"],
  emailed: { from: ["recipeland.com"], link: "recipeland.com" },
  category: "entertainment",
  async fill(ctx) {
    const form = 'form:has(input[name="user[password_confirmation]"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
