import { withPasswordRule } from "../adapters/kit/password";
import { choice, QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The form's password rule (its own wording): 8 to 32 characters with an uppercase letter, a
 * lowercase letter, and a number or a special character.
 */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*[a-z])(?=.*[^A-Za-z]).{8,32}$/;

/**
 * Both lists are labelled with every option they hold, so the global questions read them by
 * their options ("Vatican City State" reads as the state question). Matched by name instead.
 */
const QUESTIONS: SiteQuestion[] = [
  // The phone number's calling code, "United States of America +1".
  { id: "phoneCountryCode", ask: [/\| phone\.phonecountry \|/], controls: ["select"], answer: () => choice(/^united states of america \+1$/i) },
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "country")!, ask: [/\| country \| country$/], controls: ["select"] },
];

/**
 * Hilton Honors' "Join Hilton Honors" page is one form, every field required: first and last
 * name, phone (with its calling code, see QUESTIONS), email, country/region (see QUESTIONS), ZIP
 * (from which the site sets the state itself), password and its confirmation. "Join for free"
 * creates the account and goes to /join/confirmation; "It looks like you already have an
 * account with us" is the site's reply for an email it knows. There is no box to tick: "By
 * clicking Join I agree to the Hilton Honors Program Terms and Conditions ... I also agree to
 * receive special offers and promotions from Hilton via email and direct mail", so joining
 * signs up for Hilton's promotional email and mail, with no way to opt out on the form
 * (unsubscribing is in the member profile later). The run unticks only optional marketing boxes,
 * so this is unchanged. The create call carries an invisible reCAPTCHA, scored when the form is
 * sent; a challenge that shows goes to the user. No bot check was seen on 3 loads.
 */
export default {
  kind: "signup",
  id: "hilton-signup",
  name: "Hilton Honors",
  startUrl: "https://www.hilton.com/en/hilton-honors/join/",
  allowedDomains: ["hilton.com"],
  async fill(ctx) {
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Hilton takes only passwords of 8 to 32 characters with an uppercase and a lowercase letter and a number or special character");
    // One page: "Join for free" creates the account.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^join for free$/i,
      signUp: true,
      questions: QUESTIONS,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
