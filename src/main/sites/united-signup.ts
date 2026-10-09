import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const QUESTIONS: SiteQuestion[] = [
  // The birth month list reads "01 - January" to "12 - December".
  {
    id: "birthMonth",
    ask: [/^month \| birthdate\b/],
    controls: ["select"],
    answer: (p) => choice(new RegExp(`^${p.dateOfBirth.slice(5, 7)} - `)),
  },
  // The address step's "Country/region", named "countryCode", which the global questions take
  // for a phone's.
  { id: "country", ask: [/^country\/region\*? \| countrycode\b/], controls: ["select"], answer: () => choice(/^united states$/i) },
];

/**
 * United's "Create MileagePlus account" (united.com/en/us/account/join-now) takes three steps,
 * the third after the account exists. "About me" holds the email, the phone's country code and
 * number, an optional title, first, optional middle and last name, an optional suffix, the date
 * of birth (a month list, see QUESTIONS, and day and year boxes) and gender, with three unticked
 * boxes (marketing emails, offers by text, flight updates; left), then "Continue". "Address"
 * holds the country (see QUESTIONS), two address lines, city, state and ZIP, and "Create
 * account", which creates the account (the app's enroll call, "Impression: Account Created")
 * and agrees to the MileagePlus terms; there is no terms box. Only then does "Secure your
 * account" (account/security/password) ask for a password and verify the email or phone, which
 * a real run leaves to the user; a test run stops on "Create account" and sends nothing. The
 * page's cookie notice is consent by browsing and has no choice to make. No bot check showed on
 * 4 loads in the app; Chrome's automation was refused outright (Akamai).
 */
export default {
  kind: "signup",
  id: "united-signup",
  name: "United MileagePlus",
  startUrl: "https://www.united.com/en/us/account/join-now/about-me",
  allowedDomains: ["united.com"],
  fill: (ctx) =>
    fillSteps(ctx, {
      next: /^continue$/i,
      submit: /^create account$/i,
      signUp: true,
      questions: QUESTIONS,
      maxSteps: 4,
    }),
} satisfies SignupAdapter;
