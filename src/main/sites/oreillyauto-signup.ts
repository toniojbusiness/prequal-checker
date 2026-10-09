import { declineCookies } from "../adapters/kit/cookieBanner";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The create-account form and its buttons; the footer's email sign-up is outside it. */
const FORM = "div.create-account__form";

const QUESTIONS: SiteQuestion[] = [
  // The phone number's country code, a list of dialling codes that comes set to the US's +1.
  { id: "phoneCountryCode", ask: [/^country code\b/], controls: ["text"], answer: () => leave() },
];

/**
 * O'Reilly Auto Parts' create-account page is one form: first and last name, email and its
 * confirmation, password and its confirmation, a required phone number (its country code left at
 * +1) and a required ZIP code. "I would like to sign up" for O'Rewards is left unticked; the box
 * "Yes, I would like to receive O'Reilly specific email offers and special promotions" comes
 * ticked and is unticked; the page can tick it again as it redraws the form, and it is unticked
 * again. "CREATE AN ACCOUNT" agrees to the privacy policy and terms by the click itself; it sits
 * outside the form element, so the form is read by its wrapper. The O'Rewards "Find My Current
 * O'Rewards Account" search inside the wrapper stays hidden unless asked for. The cookie banner
 * is answered with "Decline". Mapped with --explore and the page's markup.
 */
export default {
  kind: "signup",
  id: "oreillyauto-signup",
  name: "O'Reilly Auto Parts",
  startUrl: "https://www.oreillyauto.com/create-account",
  allowedDomains: ["oreillyauto.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor(`${FORM} #createaccount-first-name-input`, 30_000);
    await declineCookies(ctx.cdp, { reject: /^decline$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
