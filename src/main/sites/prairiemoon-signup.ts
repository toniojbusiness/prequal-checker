import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Miva's answer when it turns the account down (its reCAPTCHA check among the reasons), shown over
 * the form it sends back: the account wasn't made, so the run goes to the user.
 */
const REFUSED = { text: /\bthe requested action cannot be performed at this time\b/i, what: "another try later (it turned the account down)" };

/** Its password box's pattern: 8 or more characters with an upper and a lower case letter and a digit. */
const PASSWORD_RULE = /^(?=.*?[A-Z])(?=.*?[a-z])(?=.*?[0-9]).{8,}$/;

/**
 * Prairie Moon Nursery (native seeds and plants), on its own Miva store. Its customer-login page
 * holds the sign-in forms and, beside them, the create form: first and last name, email and one
 * password; "Create My Account" makes the account. The page's reCAPTCHA is invisible.
 */
export default {
  kind: "signup",
  id: "prairiemoon-signup",
  name: "Prairie Moon Nursery",
  startUrl: "https://www.prairiemoon.com/customer-login.html",
  allowedDomains: ["prairiemoon.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form:has(#l-Create_Customer_Password)";
    await ctx.cdp.waitFor(form, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Prairie Moon takes only passwords of 8 or more characters with an upper and a lower case letter and a digit");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, blockers: [REFUSED], maxSteps: 2 });
  },
} satisfies SignupAdapter;
