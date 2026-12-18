import { declineCookies } from "../adapters/kit/cookieBanner";
import { withPasswordRule } from "../adapters/kit/password";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The sign-up form, in the dialog "JOIN NOW" opens. */
const FORM = 'form:has(input[name="confirmPassword"])';

/** The form's password rule, as its label words it: "Password (8 to 40 characters)". */
const PASSWORD_RULE = /^.{8,40}$/;

/**
 * Domino's Rewards has no create-account address of its own: "JOIN NOW" on the home page opens
 * a "Sign up" dialog with one form, every box required: email, a password twice, first and last
 * name and a phone number. Its "Yes, I would like to receive emails from Domino's" switch, on as
 * the dialog opens, is unticked; "By enrolling, you agree to comply with the Terms & Conditions
 * of Domino's Rewards ..." has no box. "SIGN UP" creates the account. The page's cookie pop-up is
 * answered "REJECT ALL". Its reCAPTCHA is the invisible kind, scored when the form is sent; a
 * challenge that shows goes to the user.
 */
export default {
  kind: "signup",
  id: "dominos-signup",
  name: "Domino's Rewards",
  startUrl: "https://www.dominos.com/",
  allowedDomains: ["dominos.com"],
  category: "dining",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^reject all$/i });
    await clickButton(ctx.cdp, /^join now$/i, 30_000);
    await ctx.cdp.waitFor(FORM, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Domino's takes only passwords of 8 to 40 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
