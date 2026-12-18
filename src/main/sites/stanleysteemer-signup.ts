import { declineCookies } from "../adapters/kit/cookieBanner";
import { withPasswordRule } from "../adapters/kit/password";
import { clickButtonIfShown, closeKlaviyoPopup } from "../adapters/kit/popups";
import { check, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The form's password rule, in its own words under the box: "Password must be 8 characters and
 * include a number". It turns any other down with "Password does not meet requirements", which
 * states no rule the filler can read, so the rule is declared: the first saved password that fits
 * is typed.
 */
const PASSWORD_RULE = /^(?=.*\d).{8,}$/;

/**
 * The form's terms box, "By checking this box, I agree and consent to Stanley Steemer's Terms and
 * Conditions and Privacy Policy." (privacyPolicyOptIn): no global question knows its wording and
 * the form doesn't mark it required, so it was left unticked until the site turned "Create
 * Account" down. Creating the account agrees to the terms, so it is ticked as the page is filled.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "termsAgreement", ask: [/\bprivacypolicyoptin\b/], controls: ["checkbox"], answer: () => check() }];

/**
 * Stanley Steemer (the carpet and home cleaning chain), on its own Sitefinity site:
 * /create-an-account holds a sign-in form and the create form (first and last name, email,
 * phone, an optional alternate phone, ZIP, city, state, address, the password twice), with an
 * email-offers box left unticked and a privacy-policy box, ticked. "Create Account" creates the
 * account; no cleaning is booked. Its cookie banner is answered "Continue Without Accepting", and
 * its "Sign Up for Deals On Future Cleanings!" pop-up (texts and emails) is closed, never filled.
 */
export default {
  kind: "signup",
  id: "stanleysteemer-signup",
  name: "Stanley Steemer",
  startUrl: "https://www.stanleysteemer.com/create-an-account",
  allowedDomains: ["stanleysteemer.com"],
  category: "services",
  async fill(ctx) {
    const form = "form#logOnForm, form:has(input[name='ConfirmPassword'])";
    await ctx.cdp.waitFor(form, 30_000);
    await declineCookies(ctx.cdp, { reject: /^continue without accepting$/i, timeoutMs: 6000 });
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Stanley Steemer takes only passwords of 8 or more characters with a number");
    // One page, so there is never a button to advance with.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form,
      questions: QUESTIONS,
      maxSteps: 2,
      // The deals pop-up opens a few seconds in, and again on a later step.
      beforePage: async () => {
        if (!(await closeKlaviyoPopup(ctx, 4000))) await clickButtonIfShown(ctx.cdp, /^(close|×|✕|x)$/i, 2000);
      },
    });
  },
} satisfies SignupAdapter;
