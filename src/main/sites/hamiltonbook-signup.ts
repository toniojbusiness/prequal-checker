import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its password box's limits: 6 to 15 characters. */
const PASSWORD_RULE = /^.{6,15}$/;

/**
 * Hamilton Book (Edward R. Hamilton, Bookseller), on its own store: first and last name, email,
 * the password twice and an email-alerts box, unticked if the site ticks it; "Register" makes
 * the account and opens its sign-in page; Hamilton then emails a link that confirms it, which the
 * run opens from Gmail. The page's reCAPTCHA is invisible.
 */
export default {
  kind: "signup",
  id: "hamiltonbook-signup",
  name: "Hamilton Book",
  startUrl: "https://www.hamiltonbook.com/login/register",
  allowedDomains: ["hamiltonbook.com"],
  emailed: { from: ["hamiltonbook.com"], link: "hamiltonbook.com" },
  async fill(ctx) {
    const form = "form#registration_form";
    await ctx.cdp.waitFor(`${form} input#password_confirm`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Hamilton Book takes only passwords of 6 to 15 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
