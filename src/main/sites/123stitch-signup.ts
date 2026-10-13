import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** 123Stitch (cross-stitch and needlework supplies), on its own site: the email twice and the password twice; "Create Account" makes the account. */
export default {
  kind: "signup",
  id: "123stitch-signup",
  name: "123Stitch",
  startUrl: "https://123stitch.com/cgi-bin/accounts/create_account.pl",
  allowedDomains: ["123stitch.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form:has(#create_password_confirm)";
    await ctx.cdp.waitFor(`${form} input#create_password_confirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
