import { withPasswordRule } from "../adapters/kit/password";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The form's password rule (its scripts' checks): 8 to 20 characters with an uppercase and a
 * lowercase letter, a number or one of $ ! # & @ ? % = _, and no other characters.
 */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9$!#&@?%=_])[A-Za-z0-9$!#&@?%=_]{8,20}$/;

const QUESTIONS: SiteQuestion[] = [
  // "Country/Region", a custom list the site sets from where the visitor is (USA in the US).
  // Changing it empties the ZIP, so it is left as it is.
  { id: "country", ask: [/^dropdown fp-country-code\b/], controls: ["select"], answer: () => leave() },
  // The optional mobile phone and its "Country Code" (+1): a number already on another Marriott
  // account stops the create button ("Mobile phone is already in use"), and a number given lets
  // Marriott text about stays, so both are left empty.
  { id: "phoneCountryCode", ask: [/^dropdown country-code\b/], controls: ["select"], answer: () => leave() },
  { id: "phone", ask: [/\| input-text-mobile phone \|/], controls: ["text"], answer: () => leave() },
];

/** The form's reply for an email that has an account. */
const EXISTING_ACCOUNT = /\bthe email address you entered is already in use\b|\bemail is already in use\b/i;

/**
 * Marriott Bonvoy's "Join Marriott Bonvoy for Free" page is one form: first and last name,
 * country (see QUESTIONS), ZIP, an optional mobile phone with its country code (left, see
 * QUESTIONS), email, password, and a confirm box the site enables once a password is typed. An
 * optional "personalized communications ... via email" box and "Remember me" are left as they
 * are; "By signing up, I agree to Marriott's Terms of Use and Marriott Bonvoy Terms and
 * Conditions" has no box. "Join Today" creates the account. The page loads without a bot check
 * in the explorer and in plain loads (none seen on 3 loads); Akamai scores the page as it does
 * the rest of marriott.com.
 */
export default {
  kind: "signup",
  id: "marriott-signup",
  name: "Marriott Bonvoy",
  startUrl: "https://www.marriott.com/loyalty/createAccount/createAccountPage1.mi",
  allowedDomains: ["marriott.com"],
  async fill(ctx) {
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Marriott takes only passwords of 8 to 20 characters with an uppercase and a lowercase letter and a number or one of $ ! # & @ ? % = _");
    // One page: "Join Today" creates the account.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^join today$/i,
      signUp: true,
      questions: QUESTIONS,
      existingAccount: EXISTING_ACCOUNT,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
