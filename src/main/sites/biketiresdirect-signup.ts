import { withPasswordRule } from "../adapters/kit/password";
import { choice, stateName, type SiteQuestion } from "../adapters/questions";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its state list is labelled "Billing Country", as its country list is; it is told by its name. A
 * wrong pick only shows as "Please correct the missing or invalid information before proceeding".
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "state", ask: [/\bbillingstate\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^(${p.state}|${stateName(p.state)})$`, "i")) },
];

/**
 * BikeTiresDirect's own site: its sign-in page's "Create Account" button sends the sign-in form to
 * /cart/newaccount, a form of email, password, phone and billing name and address; "Create New
 * Account" makes the account. Its password box puts back the last good value and says so in its
 * own dialog ("Pardon this interruption...") when a character is outside its set. The footer's
 * "Sign Up For Emails" is never clicked.
 */
export default {
  kind: "signup",
  id: "biketiresdirect-signup",
  name: "BikeTiresDirect",
  startUrl: "https://www.biketiresdirect.com/cart/signin",
  allowedDomains: ["biketiresdirect.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor("button.createaccountbtn", 30_000);
    await clickButton(ctx.cdp, /^create account$/i);
    await ctx.cdp.waitFor('input[name="billingfirstname"]', 30_000);
    // One page, so there is never a button to advance with.
    const run = withPasswordRule(ctx, /^[A-Za-z0-9!@#$%&*?_+-]{6,50}$/, "BikeTiresDirect takes only passwords of 6 to 50 letters, digits and !@#$%&*?_+-");
    return fillSteps(run, { next: /(?!)/, submit: /^create new account$/i, signUp: true, questions: QUESTIONS, form: 'form:has(input[name="billingfirstname"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
