import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Minimum 8 characters containing 1 of each of the following: Capital Letter, Number, Special Character". */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

/**
 * Card Kingdom's own site: its registration page asks a name, email and a password twice, and a
 * required privacy and terms box, ticked; the newsletter box is left unticked. "Submit" makes the
 * account and leaves for the sign-in page; Card Kingdom then emails a link to verify the address,
 * which the run opens from Gmail.
 */
export default {
  kind: "signup",
  id: "cardkingdom-signup",
  name: "Card Kingdom",
  startUrl: "https://www.cardkingdom.com/auth/register",
  allowedDomains: ["cardkingdom.com"],
  category: "retail-hobbies",
  emailed: { from: ["cardkingdom.com"], link: "cardkingdom.com" },
  async fill(ctx) {
    const form = 'form:has(input[name="password_confirmation"])';
    await ctx.cdp.waitFor(form, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Card Kingdom takes only passwords of 8 or more characters with a capital letter, a number and a special character");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
