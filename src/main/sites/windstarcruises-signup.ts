import { check, leave, QUESTIONS as GLOBAL_QUESTIONS, text, type SiteQuestion } from "../adapters/questions";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";
import { withPasswordRule } from "../adapters/kit/password";

/** The sign-up form, not the footer's newsletter box beside it. */
const FORM = 'form:has(input[name="termsAccepted"])';

/** The site's password rule: at least 8 characters, with a number and a special character. */
const PASSWORD_RULE = /^(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

/**
 * HubSpot's pop-ups (a brochure offer over the whole page): their close button is inside
 * HubSpot's own cross-origin frame, which the run can't click, so they are kept hidden instead.
 */
const HIDE_HUBSPOT = `(() => {
  if (document.getElementById("pq-hide-hubspot")) return;
  const style = document.createElement("style");
  style.id = "pq-hide-hubspot";
  style.textContent = '#hs-web-interactives-top-anchor, [id^="hs-overlay-cta-"] { display: none !important; }';
  document.head.append(style);
})()`;

const QUESTIONS: SiteQuestion[] = [
  // "I have read and understood that I am agreeing to the Terms & Conditions."
  { id: "termsAgreement", ask: [/\bread and understood that i am agreeing to the terms\b/], controls: ["checkbox"], answer: () => check() },
  // "MAILING ADDRESS LINE 1 *", which the global questions take for a second, optional address.
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "addressLine1")!, ask: [/^mailing address line 1\b/] },
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "addressLine2")!, ask: [/^mailing address line 2\b/] },
  // The phone number's dialling code, which follows the country of residence by itself.
  { id: "phoneCountry", ask: [/^country selector$/], controls: ["select"], answer: () => leave() },
  // The phone box (react-international-phone) reads a number typed without its dialling code as
  // starting with one: in a real run it became another country's number, and the site refused it.
  // So the US code goes first.
  { id: "phone", ask: [/\bphonenumber\b/], controls: ["text"], answer: (p) => text(`+1${p.phone}`) },
];

/**
 * Windstar's account opens from its sign-in pop-up, which /profile/ shows to a signed-out
 * visitor: its "CREATE ACCOUNT" swaps in the "Create an Account" pop-up, one form (title,
 * gender, name, date of birth, email, country of residence, language, phone, password twice, and
 * a mailing address: country, state, street, city and postal code), ending in its own "CREATE
 * ACCOUNT", greyed out until the required terms box is ticked. That button creates the account
 * and signs in. The OneTrust cookie banner is declined, and HubSpot's offer pop-ups, which cover
 * the sign-in pop-up's buttons, are hidden.
 */
export default {
  kind: "signup",
  id: "windstarcruises-signup",
  name: "Windstar Cruises",
  startUrl: "https://www.windstarcruises.com/profile/",
  allowedDomains: ["windstarcruises.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    await cdp.evaluate<void>(HIDE_HUBSPOT);
    await declineCookies(cdp, { oneTrust: true });
    await clickButton(cdp, /^create account$/i);
    await cdp.waitFor('input[name="termsAccepted"]', 15_000);
    // Another saved password would be refused, so the user picks one for this site.
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Windstar takes only passwords of at least 8 characters with a number and a special character");
    // One form, so there is never a button to advance with.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form: FORM,
      questions: QUESTIONS,
      maxSteps: 2,
      // HubSpot can open another pop-up later.
      beforePage: ({ cdp }) => cdp.evaluate<void>(HIDE_HUBSPOT),
    });
  },
} satisfies SignupAdapter;
