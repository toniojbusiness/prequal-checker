import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Your password must include: 12-128 characters an uppercase letter a lowercase letter a number a special character". */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[^A-Za-z\d]).{12,128}$/;

/**
 * TeePublic (Redbubble's group), its own site: one create form (first and last name, email,
 * password); "Create Account" creates the account and opens
 * "Verify Your Email"; TeePublic emails a link to verify the address, which the run opens from Gmail.
 */
export default {
  kind: "signup",
  id: "teepublic-signup",
  name: "TeePublic",
  startUrl: "https://www.teepublic.com/users/sign_up",
  allowedDomains: ["teepublic.com"],
  emailed: { from: ["teepublic.com"], link: "teepublic.com" },
  category: "retail-apparel",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="user[password]"]', 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "TeePublic takes only passwords of 12 to 128 characters with an uppercase and a lowercase letter, a number and a special character");
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[name="user[password]"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
