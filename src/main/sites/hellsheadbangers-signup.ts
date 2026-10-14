import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The site's password rule: 8 or more characters with a letter and a digit. */
const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;

/**
 * Hells Headbangers Records (heavy metal record label and distribution store), on its own ASP site:
 * register.asp asks first and last name, a company (left empty), a phone (no code is texted), the
 * email (its user name) and the password twice, a mailing-list box (left unticked), a billing
 * address (the US one: street, city, state and ZIP) and country, and whether to ship to the billing
 * address; its "Submit" creates the account. Its form tag sits straight inside a table, so the
 * browser closes it at once and the boxes and button stand outside it (still sent with it): the run
 * keeps to the register table instead. The cart buttons and search image are never clicked.
 */
export default {
  kind: "signup",
  id: "hellsheadbangers-signup",
  name: "Hells Headbangers Records",
  startUrl: "https://shop-hellsheadbangers.com/register.asp",
  allowedDomains: ["shop-hellsheadbangers.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "table.register-form";
    await ctx.cdp.waitFor(`${form} input[name="CustomerConfirmPassword"]`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Hells Headbangers takes only passwords of 8 or more characters with a letter and a digit");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
