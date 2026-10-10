import { withPasswordRule } from "../adapters/kit/password";
import { withUsernameRule } from "../adapters/kit/username";
import { leave, stateName, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import type { Gender } from "../../shared/types";

/**
 * The form's password rule, as it lists it: 8 to 16 characters, at least one capital letter and
 * one number, not starting with a special character, and only the special characters
 * !@#$%^*();:/\,. allowed.
 */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*\d)[A-Za-z0-9][A-Za-z0-9!@#$%^*();:/\\,.]{7,15}$/;

/**
 * The username rule, from the form's scripts: 4 to 20 characters with at least one letter, and
 * only letters, digits and @ . ~ _ - (the form's own list allows more, but the page refuses
 * spaces and any of %^{}"<>`\:/?#[]!$&'()*+,;=).
 */
const USERNAME_RULE = /^(?=.*[A-Za-z])[A-Za-z0-9@.~_-]{4,20}$/;

/**
 * Gender is a lookup box (role="combobox") listing "Male (M)", "Female (F)", "Undisclosed (U)" and
 * "Unspecified (X)": what is typed picks from the list. Only the first two are named by the
 * profile's answers as the global question reads them; the others go to the user.
 */
const GENDER: Partial<Record<Gender, [string, RegExp]>> = {
  female: ["Female", /^female \(f\)$/i],
  male: ["Male", /^male \(m\)$/i],
};

const QUESTIONS: SiteQuestion[] = [
  {
    id: "gender",
    ask: [/^gender \| gender\b/],
    controls: ["text"],
    answer: (p) => {
      const option = p.gender ? GENDER[p.gender] : undefined;
      return option ? text(option[0], [option[1]]) : null;
    },
  },
  // Already "United States of America (+1)"; the global questions would type the number into it.
  { id: "phoneCountryCode", ask: [/^phone country\/region code\b/], controls: ["text"], answer: () => leave() },
  // The address, now required ("Enter street address."): its State and Country are lookups that
  // list names only ("Washington", "United States of America"), so the state is typed by its name
  // and picked from the list, and the country, already the US, is kept. The street, apartment,
  // city and ZIP are the global questions'.
  { id: "country", ask: [/^country \| countrycode\b/], controls: ["text"], answer: () => text("United States", [/^united states of america$/i]) },
  { id: "state", ask: [/^state \| stateprovinceregion\b/], controls: ["text"], answer: (p) => text(stateName(p.state), [new RegExp(`^${stateName(p.state)}$`, "i")]) },
];

/**
 * Southwest's "Join Rapid Rewards" page (southwest.com/loyalty/enroll) is one form: first and
 * last name, gender (see QUESTIONS), date of birth, the address (see QUESTIONS),
 * the phone's country code (left on the US) and number, the email twice, a username, a password,
 * and an unticked "Send the latest news, deals, and promotional offers" box (left). The username
 * is required: the profile's, when it fits USERNAME_RULE, else the user's. The form's "Check
 * availability" button beside it is optional (the form only refuses a name it has found taken);
 * a taken name is refused once "Create account" is clicked ("Username is already in use"), and
 * then goes to the user. "Create account" enrolls in Rapid Rewards and agrees to its rules; there
 * is no terms box, and the site sends no code before or for it. An email with an account gets
 * "The account already exists". No bot check showed on 3 loads.
 */
export default {
  kind: "signup",
  id: "southwest-signup",
  name: "Southwest Rapid Rewards",
  startUrl: "https://www.southwest.com/loyalty/enroll/",
  allowedDomains: ["southwest.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="username"]', 20_000);
    const withPassword = withPasswordRule(ctx, PASSWORD_RULE, "Southwest takes only passwords of 8 to 16 characters with a capital letter and a number, not starting with a special character, and with no special characters but !@#$%^*();:/\\,.");
    const run = withUsernameRule(withPassword, USERNAME_RULE, "Southwest takes only usernames of 4 to 20 characters with a letter, and with no characters but letters, digits and @ . ~ _ -");
    // One page: "Create account" creates the account.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      questions: QUESTIONS,
      existingAccount: /\bthe account already exists\b/i,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
