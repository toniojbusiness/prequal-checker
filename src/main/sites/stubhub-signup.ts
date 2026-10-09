import { check, leave, type SiteQuestion } from "../adapters/questions";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";

/** The create-account form, which opens over the sign-in page. */
const FORM = 'form:has(input[name="smsTermsAccepted"])';

const QUESTIONS: SiteQuestion[] = [
  // "I agree to receive SMS from StubHub for verification.", required to create the account: it
  // agrees to the texts that verify the phone number, not to marketing.
  { id: "termsAgreement", ask: [/\bagree to receive sms from stubhub for verification\b/], controls: ["checkbox"], answer: () => check() },
  // The phone number's country code, a list of dialling codes that comes set to the US's +1.
  { id: "phoneCountryCode", ask: [/^country code\b/], controls: ["text"], answer: () => leave() },
];

/**
 * The form marks its new password as the one already saved (autocomplete="current-password"),
 * which reads as a sign-in form, whose boxes a sign-up never fills. It is the create-account form
 * (the sign-in page asks for the email first, and its password on a later page), so the hint is
 * corrected.
 */
async function markNewPassword(ctx: AdapterContext): Promise<void> {
  await ctx.cdp.evaluate(`document.querySelectorAll('${FORM} input[type="password"][autocomplete="current-password"]').forEach(el => el.setAttribute("autocomplete", "new-password"))`);
}

/**
 * StubHub's sign-in page ("Sign in to StubHub") asks for the email first; its "Create an account"
 * button opens the create form over it instead: first and last name, email, a phone number (its
 * country code left at +1), a password of at least 6 characters and a required box agreeing to
 * verification texts (see QUESTIONS), ending in "Create Account", greyed out until the form is
 * complete. The sign-in page says signing in or creating an account agrees to the user agreement.
 * The site may text a code to verify the phone after the account is created. The page runs an
 * invisible reCAPTCHA, scored when the form is sent; a challenge that shows goes to the user.
 * Mapped with --explore and the page's script.
 */
export default {
  kind: "signup",
  id: "stubhub-signup",
  name: "StubHub",
  startUrl: "https://my.stubhub.com/secure/login",
  allowedDomains: ["stubhub.com"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^create an account$/i, 30_000);
    await ctx.cdp.waitFor(`${FORM} input[name="firstName"]`, 15_000);
    await markNewPassword(ctx);
    return fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form: FORM,
      questions: QUESTIONS,
      // The form may be drawn again after loading.
      beforePage: (ctx) => markNewPassword(ctx),
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
