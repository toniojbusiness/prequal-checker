import { declineCookies } from "../adapters/kit/cookieBanner";
import { withPasswordRule } from "../adapters/kit/password";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The form's password rule (register.js, register.validatePassword): 13 to 20 characters, only
 * letters, digits and @'.~#$%^*-+=!_, and three of a number, a capital letter, a lowercase letter
 * and a symbol, the symbol counting only at the end.
 */
const takesPassword = (password: string) =>
  password.length > 12 &&
  password.length <= 20 &&
  /^[a-zA-Z0-9@'.~#$%^*\-+=!_]+$/.test(password) &&
  [/\d/, /[A-Z]/, /[a-z]/, /[@'.~#$%^*\-+=!_]$/].filter((re) => re.test(password)).length >= 3;

const QUESTIONS: SiteQuestion[] = [
  // Required, and "Online" is already chosen, as the site's script expects for a web sign-up.
  { id: "signupProperty", ask: [/^which caesars rewards property are you signing up from\b/], controls: ["select"], answer: () => leave() },
];

/**
 * Caesars Rewards' "Create Account" page (caesars.com/a/security/register.aspx, which "Join Now"
 * reaches through caesars.com/program's "Create a new account" card) is one form: first and last
 * name, country, state and ZIP, date of birth (MM/DD/YYYY, masked), phone, the property signed
 * up from (see QUESTIONS), email, a password (see takesPassword) and a required terms box, then
 * "JOIN US", which creates the account at once ("Your account has been successfully created and
 * your account number is ..."); nothing is emailed or texted. "JOIN US" is a link run by the
 * page's script, given the button role so the scan counts it. The click first runs an invisible
 * reCAPTCHA (data-size="invisible"), which may raise a challenge for the user when it scores
 * the request as risky. The script refuses Missouri addresses and some countries. Its own Enter
 * key handler submits the form from any field, so nothing on the page may press Enter. Imperva
 * guards the site (it refused an automated Chrome outright) but showed no check in the app on 5
 * loads. The OneTrust cookie banner is declined.
 */
export default {
  kind: "signup",
  id: "caesars-signup",
  name: "Caesars Rewards",
  startUrl: "https://www.caesars.com/a/security/register.aspx",
  allowedDomains: ["caesars.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { oneTrust: true });
    const run = withPasswordRule(ctx, takesPassword, "Caesars takes only passwords of 13 to 20 characters with three of a number, a capital letter, a lowercase letter and a final symbol");
    // One page: "JOIN US" creates the account.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^join us$/i,
      signUp: true,
      questions: QUESTIONS,
      maxSteps: 2,
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(`void document.getElementById("btn-sign-up")?.setAttribute("role", "button")`);
      },
    });
  },
} satisfies SignupAdapter;
