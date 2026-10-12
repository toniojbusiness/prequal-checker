import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Dave & Adam's own site: its register form, drawn by script, with a password twice; "Create
 * Account" makes the account.
 */
export default {
  kind: "signup",
  id: "dacardworld-signup",
  name: "Dave & Adam's",
  startUrl: "https://www.dacardworld.com/register",
  allowedDomains: ["dacardworld.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
