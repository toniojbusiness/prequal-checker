import { handOffIfBlocked } from "../adapters/guards";
import { declineCookies } from "../adapters/kit/cookieBanner";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * OXO's "Create an Account" page (Magento, /customer/account/create/) is one form: first and
 * last name, an optional date of birth, email, a password (8 or more characters from 3 of lower
 * case, upper case, digits and symbols) and its confirmation, then "Yes, add me to the Oxo
 * newsletter and marketing emails", left as it is. "Sign Up" creates the account and, by the
 * click itself, agrees to OXO's Privacy Policy and Terms. The page loads an invisible reCAPTCHA,
 * which can turn into a challenge after the click. The footer's "Stay in Touch!" email box has
 * its own "Submit", outside the form. Cloudflare checks the visitor ("Performing security
 * verification") on a fresh session's first page, on 5 of 5 loads seen, and on the create page
 * after the home page had passed, on 2 of 2; that goes to the user.
 * The date of birth is left: Magento checks it against its own date format when the form is
 * sent, and the form's script couldn't be read behind Cloudflare to confirm which.
 * The cookie banner is answered with "NECESSARY ONLY".
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "dateOfBirth", ask: [/\bdate of birth\b/], controls: ["text"], answer: () => leave() },
];

export default {
  kind: "signup",
  id: "oxo-signup",
  name: "OXO",
  startUrl: "https://www.oxo.com/customer/account/create/",
  allowedDomains: ["oxo.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="password_confirmation"])';
    // The check replaces the page, so the form can't show until the user has passed it.
    await handOffIfBlocked(ctx);
    await ctx.cdp.waitFor(form, 30_000);
    await declineCookies(ctx.cdp, { reject: /^necessary only$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
