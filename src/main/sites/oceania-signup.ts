import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/** The registration form, not the header's hidden sign-in form. */
const FORM = 'form:has([name="confirmEmailAddress"])';

const QUESTIONS: SiteQuestion[] = [
  // "Do you have an existing reservation?" and "Do You Have A Travel Advisor Outside Oceania?":
  // Yes or No, both required by the site's form settings though not marked so.
  { id: "existingReservation", ask: [/\bexistingreservation\b/], controls: ["select"], answer: () => choice(/^no$/i) },
  { id: "travelAdvisor", ask: [/\bworkingwithta\b/], controls: ["select"], answer: () => choice(/^no$/i) },
  // Optional, and giving one tells the site it may call you: its form settings send doNotCall
  // false with a phone number and true without one.
  { id: "phone", ask: [/\bphonenumber\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Oceania Cruises' header "SIGN IN / CREATE ACCOUNT" links "Create Account" to /register/, a
 * form in two steps. The first asks for title, name, country, state, phone and email; its NEXT
 * looks the email up first (the site's code posts it to its existing-account check) and shows
 * the second step only once the lookup answers that the email is new, a moment later: confirm
 * email, password twice, whether you have a reservation or a travel advisor outside Oceania,
 * and a marketing emails box left as it is, ending in "Register", which creates the account
 * and signs in. A known email stays on the first step with the site's "already exists in our
 * system" message. The OneTrust cookie banner is declined.
 */
export default {
  kind: "signup",
  id: "oceania-signup",
  name: "Oceania Cruises",
  startUrl: "https://www.oceaniacruises.com/register/",
  allowedDomains: ["oceaniacruises.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { oneTrust: true });
    await ctx.cdp.waitFor('input[name="firstName"]', 30_000);
    return fillSteps(ctx, {
      next: /^next$/i,
      submit: /^register$/i,
      signUp: true,
      form: FORM,
      questions: QUESTIONS,
      existingAccount: /\bthe email you are attempting to register already exists\b/i,
      maxSteps: 3,
    });
  },
} satisfies SignupAdapter;
