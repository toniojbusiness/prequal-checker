import { DEEP } from "../cdp";
import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";
import { submitEmailStep } from "../adapters/kit/signupSteps";

/**
 * The date of birth is three number boxes (react-date-picker), named "month", "day" and "year"
 * and labelled only by the "Date of Birth" above them, which would read the whole date into each.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "birthMonth", ask: [/(^|\| )month( \||$)/], controls: ["text"], answer: (p) => text(p.dateOfBirth.slice(5, 7)) },
  { id: "birthDay", ask: [/(^|\| )day( \||$)/], controls: ["text"], answer: (p) => text(p.dateOfBirth.slice(8, 10)) },
  { id: "birthYear", ask: [/(^|\| )year( \||$)/], controls: ["text"], answer: (p) => text(p.dateOfBirth.slice(0, 4)) },
];

/** Page-side: where the email step led, once its lookup has answered. */
const AFTER_EMAIL = `(() => {
  ${DEEP}
  if (deepAll("button#signup").some(el => el.getClientRects().length > 0)) return "register";
  if (/^\\/(login|otp|link-oa)\\b/.test(location.pathname)) return "sign-in";
  return "";
})()`;

/**
 * ASICS' account is a OneASICS account, served from id.asics.com, where the store's login page
 * redirects. Its first page, "Sign In | Create Account", asks only for the email; Continue looks
 * it up (an emailExists request) and then opens /register for a new email, or for a known one
 * /login ("Welcome Back!"), /otp or /link-oa, which end the run. The register page ("Create
 * Account") is mapped from the site's scripts, not seen, since reaching it means sending an
 * email: for the US store's client (sfcc_us_asics_web) it asks for first and last name, gender
 * ("Men", "Women", "Prefer Not to Disclose", "Not Specified"), date of birth, country (preset to
 * the United States from the locale) and a password of at least 8 characters, all required, then
 * a newsletter box the US store ticks itself, which is unticked. "Create Account" agrees to the
 * OneASICS and ASICS terms by the click itself. After it, the site signs in to the store through
 * Salesforce Commerce Cloud's callback. The modal cookie banner is OneTrust's.
 */
export default {
  kind: "signup",
  id: "asics-signup",
  name: "ASICS",
  startUrl: "https://www.asics.com/us/en-us/login/",
  allowedDomains: ["asics.com", "commercecloud.salesforce.com"],
  platform: "sfcc",
  async fill(ctx) {
    const { cdp } = ctx;
    await declineCookies(cdp, { oneTrust: true, timeoutMs: 15_000 });
    await submitEmailStep(ctx, /^email\b/, /^continue$/i);
    // The lookup answers asynchronously, and the next page is drawn after it.
    const deadline = Date.now() + 30_000;
    let next = "";
    while (!(next = await cdp.evaluate<string>(AFTER_EMAIL))) {
      if (Date.now() > deadline) {
        await ctx.handOff("ASICS didn't move on from its email step. Go on to its create-account form in the panel, then click Continue in the sidebar.");
        break;
      }
      await cdp.sleep(500);
    }
    if (next === "sign-in") {
      ctx.log("The site already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: "form:has(button#signup)", questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
