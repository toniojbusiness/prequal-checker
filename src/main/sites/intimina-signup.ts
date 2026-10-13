import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** INTIMINA (menstrual cups and intimate care), on its own US store: its register page asks the email, a username and the name, with an offers box left unticked; "Create new account" creates the account and emails a link to set its password, opened from Gmail. An email it has an account for is answered "The e-mail address ... is already taken". */
export default {
  kind: "signup",
  id: "intimina-signup",
  name: "INTIMINA",
  startUrl: "https://www.intimina.com/user/register",
  allowedDomains: ["intimina.com"],
  emailed: { from: ["intimina.com"], link: "intimina.com" },
  category: "retail-beauty",
  async fill(ctx) {
    const form = 'form:has(input[name*="mail" i])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create new account$/i, signUp: true, form, existingAccount: /\bthe e-?mail address\b.*\bis already (taken|registered|in use)\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
