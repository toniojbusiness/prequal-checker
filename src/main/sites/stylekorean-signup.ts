import { withPasswordRule } from "../adapters/kit/password";
import { check, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The form's password rule, in its own words: "Enter 8 characters with uppercase, lowercase letters, and numbers". */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

/**
 * The required consent to the collection and use of personal information and the age confirmation,
 * which agree as a terms box does (the optional consent of the same wording ends "(Optional)").
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "termsAgreement", ask: [/^consent to the collection and use of personal information\s*\(required\)/], controls: ["checkbox"], answer: () => check() },
  { id: "termsAgreement", ask: [/^i confirm that i am 16 years of age or older\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * StyleKorean.com, on its own storefront. Its register page is one form: email twice, the password
 * twice, then boxes drawn as role="checkbox" buttons: the required Terms of Use, the required
 * consent to the collection and use of personal information and the required age confirmation
 * (16 or older), all ticked (see QUESTIONS), and optional marketing, email, push and advertising
 * consents (unticked if the site ticks them). "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "stylekorean-signup",
  name: "StyleKorean.com",
  startUrl: "https://www.stylekorean.com/register",
  allowedDomains: ["stylekorean.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="confirmEmail"])';
    await ctx.cdp.waitFor(form, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "StyleKorean.com takes only passwords of at least 8 characters with an uppercase and a lowercase letter and a number");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
