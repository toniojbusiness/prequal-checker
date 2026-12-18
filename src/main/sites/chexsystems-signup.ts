import { withPasswordRule } from "../adapters/kit/password";
import { withUsernameRule } from "../adapters/kit/username";
import { choice, leave, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import type { Profile } from "../../shared/types";

/**
 * The portal's password rule, from its form: 12 to 32 characters, with an uppercase letter, a
 * lowercase letter, a number and one of ! @ # $ % ^ & + (and no other special character). It may
 * not hold the username or the first, middle or last name, forwards or backwards.
 */
const PASSWORD_PATTERN = /^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[!@#$%^&+])[a-zA-Z0-9!@#$%^&+]{12,32}$/;

function passwordFits(password: string, profile: Profile): boolean {
  if (!PASSWORD_PATTERN.test(password)) return false;
  const lower = password.toLowerCase();
  const backwards = (word: string) => [...word].reverse().join("");
  return [profile.username, profile.firstName, profile.middleName.length > 1 ? profile.middleName : "", profile.lastName]
    .map((word) => word.trim().toLowerCase())
    .filter(Boolean)
    .every((word) => !lower.includes(word) && !lower.includes(backwards(word)));
}

/** The portal's username rule, from its form: 8 to 25 letters, digits or _ . # $ % + / ^ ' -, and not an email address. */
const USERNAME_RULE = /^[A-Za-z0-9_.#$%+/^'-]{8,25}$/;

/**
 * The form's Social Security number, its repeat and the phone number are each three boxes that
 * say only "Area code", "Exchange code" and "Subscriber number", with no name or id; the street's
 * two lines both say only "Enter Address". Each is given a name saying what it is, which the
 * questions below and the global ones then read. The form's own code never reads a box's name.
 */
const NAME_BOXES = `(() => {
  const named = (el, as) => { if (!el.name) el.name = as; };
  for (const [host, what] of [["#ssnCtrl1", "ssn"], ["#verifyssnCtrl1", "ssn"], ["#cellphoneCtrl1", "phone"]]) {
    document.querySelectorAll(host + " [formcontrolname]").forEach(el => named(el, what + " " + el.getAttribute("formcontrolname")));
  }
  document.querySelectorAll('[formcontrolname="address1Ctrl"]').forEach(el => named(el, "address line 1"));
  document.querySelectorAll('[formcontrolname="address2Ctrl"]').forEach(el => named(el, "address line 2"));
  document.querySelectorAll('[formcontrolname^="prev"]').forEach(el => named(el, "previous " + el.getAttribute("formcontrolname")));
})()`;

const QUESTIONS: SiteQuestion[] = [
  // A previous last name and up to three previous addresses, all optional: the profile holds none.
  { id: "previousDetails", ask: [/\bprevious\b/], controls: ["text", "select"], answer: () => leave() },
  // The Social Security number and its repeat, in three boxes each (see NAME_BOXES).
  { id: "ssn", ask: [/\bssn area\b/], controls: ["text"], answer: (p) => text(p.ssn.slice(0, 3)) },
  { id: "ssn", ask: [/\bssn exchange\b/], controls: ["text"], answer: (p) => text(p.ssn.slice(3, 5)) },
  { id: "ssn", ask: [/\bssn subscriber\b/], controls: ["text"], answer: (p) => text(p.ssn.slice(5)) },
  // The phone number, in three boxes, and its kind: "Mobile" (as the form starts) or "Phone".
  { id: "phoneAreaCode", ask: [/\bphone area\b/], controls: ["text"], answer: (p) => text(p.phone.slice(0, 3)) },
  { id: "phonePrefix", ask: [/\bphone exchange\b/], controls: ["text"], answer: (p) => text(p.phone.slice(3, 6)) },
  { id: "phoneLineNumber", ask: [/\bphone subscriber\b/], controls: ["text"], answer: (p) => text(p.phone.slice(6)) },
  { id: "phoneType", ask: [/\bphone phonetype\b/], controls: ["select"], answer: (p) => (p.phoneType === "mobile" ? choice(/^mobile$/i) : p.phoneType ? choice(/^phone$/i) : leave()) },
  // The optional driver's license's "State of Issuance", which the global questions take for the address's state.
  { id: "stateOfIssuance", ask: [/\bstate of issuance\b/], controls: ["text", "select"], answer: () => leave() },
];

/** What the portal says once the account is made, over its form, with a "Login" button. */
const MADE = /registration has been successfully completed/i;

/**
 * The ChexSystems Consumer Portal's account (chexsystems.com, "Register"; the portal is on FIS's
 * chexsystems-ds.fiscloudservices.com), free, for the consumer disclosure and score reports, a
 * security freeze, alerts and disputes. Its "Registration Form" has three steps:
 *
 * 1. "Personal Details": the legal name, the date of birth, the Social Security number twice (a
 *    government ID, so not a simple sign-up), the email, the phone and the address, then
 *    "Continue". A test run stops here, as the step asks the SSN.
 * 2. "Identity Protection Questions": a timed quiz on the user's records, which only the user can
 *    answer, then "Continue".
 * 3. "Complete Registration": a username (see USERNAME_RULE), a password twice (see
 *    PASSWORD_PATTERN), an optional driver's license number (left empty), how ChexSystems should
 *    send its letters ("Mail" or "Portal", the user's choice) and the box "Check here to indicate
 *    that you have read and agree to the Terms of Use" (ticked), then "Submit", which makes the
 *    account: "Welcome ... Your registration has been successfully completed."
 *
 * Steps 2 and 3 are read from the portal's scripts: they show only once step 1 is sent. The page
 * runs reCAPTCHA's invisible check, with nothing to tick.
 */
export default {
  kind: "signup",
  id: "chexsystems-signup",
  name: "ChexSystems Consumer Portal",
  startUrl: "https://chexsystems-ds.fiscloudservices.com/#/registration",
  allowedDomains: ["fiscloudservices.com"],
  category: "finance",
  asks: ["government-id"],
  async fill(ctx) {
    await ctx.cdp.waitFor("#FirstNameCtrl", 30_000);
    const named = withUsernameRule(ctx, USERNAME_RULE, "ChexSystems takes only usernames of 8 to 25 letters, digits or _ . # $ % + / ^ ' -");
    const ruled = withPasswordRule(named, passwordFits, "ChexSystems takes only passwords of 12 to 32 characters with an uppercase letter, a lowercase letter, a number and one of ! @ # $ % ^ & +, without your name or username");
    const made = await fillSteps(ruled, {
      next: /^continue$/i,
      submit: /^submit$/i,
      signUp: true,
      questions: QUESTIONS,
      madeText: MADE,
      maxSteps: 6,
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(NAME_BOXES);
      },
    });
    if (made !== "submitted") return made;
    // Its answer to "Submit" is a dialog over the form, which also tells a refusal ("Registration failed").
    try {
      await ctx.cdp.waitUntil(`${MADE}.test(document.body.innerText)`, 20_000, "ChexSystems' word that the registration is completed");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      throw new Error("ChexSystems didn't say the registration was completed, so the account may not be made");
    }
    return made;
  },
} satisfies SignupAdapter;
