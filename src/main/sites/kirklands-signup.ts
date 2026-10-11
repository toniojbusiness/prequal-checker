import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The optional "Mobile Number" is for the texts boxes beside it, so it is left. */
const QUESTIONS: SiteQuestion[] = [{ id: "mobileNumber", ask: [/^mobile number \| phone\b/], controls: ["text"], answer: () => leave() }];

/**
 * Kirkland's, on its own storefront. Its sign-in page holds the sign-in form and, beside it, the
 * create-account form: first and last name, email, password, an SMS updates box and a "Text me
 * Special Offers" box (unticked if the site ticks them), an optional mobile number (left, see
 * QUESTIONS) and a box joining its free K Club Rewards, left as the site has it. "Create Account"
 * creates the account; the footer's "Sign Up" joins the mailing list and is outside the form.
 */
export default {
  kind: "signup",
  id: "kirklands-signup",
  name: "Kirkland's",
  startUrl: "https://www.kirklands.com/user/login.jsp",
  allowedDomains: ["kirklands.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="passwordNewMember"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
