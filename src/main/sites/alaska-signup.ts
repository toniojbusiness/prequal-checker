import { clickButtonIfShown } from "../adapters/kit/popups";
import { withPasswordRule } from "../adapters/kit/password";
import { choice, leave, QUESTIONS as GLOBAL_QUESTIONS, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The form's password rule (its own wording): at least 8 characters with an uppercase and a lowercase letter and a number. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

const globalQuestion = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

/** The user ID rule, as the form words it: "a minimum of 7 characters and at least 1 letter. Cannot use spaces or symbols." */
const USER_ID_RULE = /^(?=.*[A-Za-z])[A-Za-z0-9]{7,}$/;

/**
 * The form's boxes are Auro web components whose labels the scan doesn't read, so they are known
 * by their names and ids alone.
 */
const QUESTIONS: SiteQuestion[] = [
  // "Date of birth": a Month list ("01 - January"), and Day ("DD") and Year ("YYYY") boxes.
  {
    id: "birthMonth",
    ask: [/^month \| native-select-month-input$/],
    controls: ["select"],
    answer: (p) => choice(new RegExp(`^${p.dateOfBirth.slice(5, 7)} - `)),
  },
  { ...globalQuestion("birthDay"), ask: [/^day \| day-input-input$/], controls: ["text"] },
  { ...globalQuestion("birthYear"), ask: [/^year \| year-input-input$/], controls: ["text"] },
  // "Country code" (United States/Canada +1) and the mailing address' "Country" (United States)
  // start out set to the US, so both are left.
  { id: "phoneCountryCode", ask: [/^country-calling-code-input\b/], controls: ["text"], answer: () => leave() },
  { id: "country", ask: [/^enrollment-mailingaddress-countrycode-input\b/], controls: ["text"], answer: () => leave() },
  // "State/province/territory": once 5 digits are typed in the ZIP box, the site looks the ZIP up
  // and sets the city and this list itself, so it is left to that lookup.
  { id: "state", ask: [/^enrollment-mailingaddress-state-input\b/], controls: ["text"], answer: () => leave() },
  // The optional "Preferred departure airport", a home airport the profile doesn't hold.
  { id: "departureAirport", ask: [/^preferred-departure-city-input\b/], controls: ["text"], answer: () => leave() },
  // "Use your email or create a user ID with a minimum of 7 characters and at least 1 letter.":
  // the profile's username where it fits USER_ID_RULE, else the email. One the site refuses
  // (taken) goes to the user, with what the site says, as the global username's does.
  {
    id: "username",
    ask: [/^userid \| enrollment-userid-input\b/],
    controls: ["text"],
    answer: (p) => text(USER_ID_RULE.test(p.username) ? p.username : p.email),
  },
  // A user name and password box kept off screen, see-through and out of the tab order, for
  // password managers. Never typed into.
  { id: "decoyLogin", ask: [/^dummy(username|password)\b/], controls: ["text"], answer: () => leave() },
];

/** The site's replies for someone who is already a member. */
const EXISTING_ACCOUNT = /\bgreat news! you already have an? atmos rewards (account|number)\b|\bwe found matching information\b/i;

/**
 * The "Join Atmos Rewards" button is an <auro-button> whose own <button> sits in its shadow root
 * and shows the host's text through a slot, so the button reads as empty. It is given its text
 * as its label, so `submit` can name it.
 */
const LABEL_JOIN_BUTTON = `(() => {
  const host = document.querySelector('auro-button[data-testid="auro-enroll-submit"]');
  const button = host?.shadowRoot?.querySelector("button");
  if (button && !button.getAttribute("aria-label")) button.setAttribute("aria-label", host.textContent.trim());
})()`;

/**
 * Atmos Rewards, the loyalty program Alaska Airlines' Mileage Plan and HawaiianMiles became, so
 * one account covers both airlines: hawaiianairlines.com sends its members to this page too. The
 * "Join Atmos Rewards" page (alaskaair.com/atmosrewards/enroll) is one form: first, optional
 * middle and last name, an optional suffix (left), gender (M, F, X or U as on the travel ID; the
 * profile's male or female, else the user's), date of birth in parts (see QUESTIONS), phone with
 * its calling code, email, the mailing address (see QUESTIONS for its country and state), an
 * optional preferred departure airport (left), a user ID (the profile's username where it fits
 * the site's rule, else the email, which the site allows; see QUESTIONS) and a password. "Yes, I need access to my account information" (for an existing member's number)
 * and the optional "Join our email list" box are left as they are; "By joining Atmos Rewards, I
 * agree to the Atmos Rewards terms and conditions" has no box. "Join Atmos Rewards" creates the
 * account (see LABEL_JOIN_BUTTON), after which the site signs the new member in and opens the
 * account overview; nothing in the page's scripts sends a code. The page's cookie notice, a
 * dialog over the form, is dismissed first. The create call carries an invisible reCAPTCHA
 * Enterprise score; a challenge that shows goes to the user. Fastly's browser check, which shows
 * a picture CAPTCHA to automated Chrome, cleared by itself in the app on 5 of 5 loads.
 */
export default {
  kind: "signup",
  id: "alaska-signup",
  name: "Atmos Rewards (Alaska Airlines, Hawaiian Airlines)",
  startUrl: "https://www.alaskaair.com/atmosrewards/enroll",
  allowedDomains: ["alaskaair.com"],
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^dismiss$/i);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Atmos Rewards takes only passwords of at least 8 characters with an uppercase and a lowercase letter and a number");
    // One page: "Join Atmos Rewards" creates the account.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^join atmos rewards$/i,
      signUp: true,
      questions: QUESTIONS,
      existingAccount: EXISTING_ACCOUNT,
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(LABEL_JOIN_BUTTON);
      },
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
