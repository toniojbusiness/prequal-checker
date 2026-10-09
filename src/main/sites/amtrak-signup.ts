import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The form's password rule (its own pattern and wording): 10 to 64 characters with an uppercase
 * and a lowercase letter, a number and a special character, from letters, digits and
 * @ # $ % ^ & * - _ + = [ ] { } | \ : ' , ? / ` ~ " ( ) ; ! and a "." not before an "@".
 */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[^A-Za-z0-9])(?:[A-Za-z\d@#$%^&*\-_+=[\]{}|\\:',?/`~"();!]|\.(?!@)){10,64}$/;

/**
 * Amtrak Guest Rewards' "Join Amtrak Guest Rewards!" page: amtrak.com/guestrewards/enroll.html
 * opens Amtrak's Azure AD B2C sign-up page on login.amtrak.com, one form: first and last name, a
 * new password and its confirmation, email, mobile phone and country (United States or Canada),
 * all required, and an optional "Get flash sales, Amtrak Guest Rewards promotions and account
 * updates sent directly to your inbox" Yes/No choice, left as it is. "By clicking join, you
 * acknowledge you have read and agree to the program terms, including the binding arbitration
 * agreement" has no box. "JOIN" creates the account; what follows it is unseen. The page's
 * settings mark no field to be verified, so it sends no code. Akamai watches the page; no check
 * showed on 4 loads.
 */
export default {
  kind: "signup",
  id: "amtrak-signup",
  name: "Amtrak Guest Rewards",
  startUrl: "https://www.amtrak.com/guestrewards/enroll.html",
  allowedDomains: ["amtrak.com"],
  async fill(ctx) {
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Amtrak takes only passwords of 10 to 64 characters with an uppercase and a lowercase letter, a number and a special character");
    // One page: "JOIN" creates the account.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^join$/i,
      signUp: true,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
