import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/** The join form; the header search box sits outside it. */
const FORM = 'form:has([name="newRewardsCustomer_Email"])';

/** The birthday box takes only month and day ("Birthday (MM/DD)"), behind an input mask. */
const QUESTIONS: SiteQuestion[] = [
  { id: "birthMonthDay", ask: [/newrewardscustomer_birthday/], controls: ["text"], answer: (p) => text(`${p.dateOfBirth.slice(5, 7)}/${p.dateOfBirth.slice(8, 10)}`) },
];

/**
 * Musician's Friend's sign-up page (/myaccount/signup, "Join Musician's Friend Rewards"), linked
 * from its sign-in page's "Join for free today": first and last name, email, an optional
 * "Birthday (MM/DD)", a password and "Verify Password", then a reCAPTCHA checkbox, ending in
 * "Join Now", greyed out until the CAPTCHA is ticked. The user ticks it (captchaAtSubmit) before
 * the run clicks "Join Now". Joining creates the account in the free Rewards program and, by the
 * click, agrees to the purchase terms and to receiving Musician's Friend's marketing emails, with
 * no box to opt out; the choices can be changed later in My Account. Guitar Center owns the store,
 * but its accounts are its own: a different platform (ATG's ProfileFormHandler, against Guitar
 * Center's Next.js login) and its own Rewards program, so Guitar Center is a separate adapter.
 * The cookie banner is modal and answered "Deny Cookies". The home page showed an email-offer
 * pop-up ("Decline Offer") while mapping, never this page.
 */
export default {
  kind: "signup",
  id: "musicians-friend-signup",
  name: "Musician's Friend",
  startUrl: "https://www.musiciansfriend.com/myaccount/signup",
  allowedDomains: ["musiciansfriend.com"],
  captchaAtSubmit: true,
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^deny cookies$/i, timeoutMs: 10_000 });
    await ctx.cdp.waitFor(`${FORM} [name="firstName"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join now$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
