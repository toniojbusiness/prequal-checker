import { ageOn, check, leave, type SiteQuestion } from "../adapters/questions";
import { clickLink } from "../adapters/kit/links";
import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The site's password rule: 8 to 16 characters, no spaces, a lowercase letter, a capital, a number and a symbol. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~])\S{8,16}$/;

const QUESTIONS: SiteQuestion[] = [
  // The required "at least 13" box, labelled by the site's script; named isUserAtLeast13.
  {
    id: "ageAffirmation",
    ask: [/\bisuseratleast13\b/],
    controls: ["checkbox"],
    answer: (p) => (p.dateOfBirth && ageOn(p.dateOfBirth, new Date()) >= 13 ? check() : null),
  },
  // The optional date of birth (Month, Day and Year boxes named extension_dateOfBirth_*): once
  // it says 21 or older, the script shows a "deals on alcohol" yes/no beside it.
  { id: "birthDate", ask: [/\bextension_dateofbirth_(month|day|year)\b/], controls: ["text", "select"], answer: () => leave() },
];

/**
 * Winn-Dixie's account is kept by Southeastern Grocers' Azure AD B2C tenant at login.winndixie.com
 * (policy B2C_1A_signup_signin), which Harveys Supermarkets and Fresco y Más use too: their terms
 * boxes name all three banners' rewards terms, so one account may span them, unverified.
 * /V2/B2CAccounts/SignUpSignIn redirects to its "Log in" page (phone number or email), whose
 * "Sign up now" link opens the sign-up, in two pages, as the tenant's scripts (common.js) lay out:
 *
 * 1. "Sign Up": the email alone. "Send verification code" emails a code, which goes to the user
 *    or Gmail types from the email (see SignupAdapter.emailed);
 *    "Verify code" checks it, and the script then clicks the page's hidden Continue itself.
 * 2. "Account details": first and last name (letters, spaces, hyphens and apostrophes only), a
 *    required phone number (10 digits), a 5-digit ZIP code, an optional date of birth, the
 *    password twice, a required "at least 13" box, an optional "Yes, sign me up to receive all
 *    emails from Winn-Dixie" box left as it is, and the required terms box, ending in "Create
 *    account", which creates it.
 *
 * Page 2 is unseen here, since reaching it takes the code. The date of birth is left: filled in
 * as 21 or older, it shows a "deals on alcohol" yes/no. The home page's welcome pop-up covers
 * its own sign-up link, so the run starts at the redirect instead.
 */
export default {
  kind: "signup",
  id: "winn-dixie-signup",
  name: "Winn-Dixie",
  startUrl: "https://www.winndixie.com/V2/B2CAccounts/SignUpSignIn",
  allowedDomains: ["winndixie.com"],
  testRunSideEffect: "emails you a verification code",
  emailed: { from: ["winndixie.com"] },
  async fill(ctx) {
    await clickLink(ctx.cdp, /^sign up now$/i, 30_000);
    await ctx.cdp.waitFor("#emailVerificationControlv2_but_send_code, #email", 20_000);
    // Another saved password would be refused, so the user picks one for this site.
    const run = withPasswordRule(
      ctx,
      PASSWORD_RULE,
      "Winn-Dixie takes only passwords of 8 to 16 characters, without spaces, with a lowercase letter, a capital, a number and a symbol",
    );
    return fillSteps(run, {
      next: /^(send verification code|verify code)$/i,
      submit: /^create account$/i,
      signUp: true,
      maxSteps: 6,
      questions: QUESTIONS,
      existingAccount: /\bthis email address (or phone number )?has an account associated with it\b/i,
      blockers: [{ selector: "#emailVerificationCode", what: "the code it emailed you", emailed: true }],
    });
  },
} satisfies SignupAdapter;
