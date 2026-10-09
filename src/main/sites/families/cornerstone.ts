import type { Cdp } from "../../cdp";
import { withPasswordRule } from "../../adapters/kit/password";
import { leave, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../../adapters/types";

/**
 * SecuredVisit's email sign-up lightbox, which the brands' tag manager opens over the page a few
 * seconds after it loads on some visits. Its close button is inside the frame, which is
 * cross-origin, so the run can't click it.
 */
const LIGHTBOX = 'iframe[src*="securedvisit.com/lightbox"]';
const lightboxShown = (cdp: Cdp) =>
  cdp.evaluate<boolean>(`[...document.querySelectorAll(${JSON.stringify(LIGHTBOX)})].some(f => f.getBoundingClientRect().width > 50)`);

/** Hands the lightbox to the user if it covers the page; does nothing otherwise. */
async function closeLightbox(ctx: AdapterContext): Promise<void> {
  if (await lightboxShown(ctx.cdp)) {
    await ctx.handOff("A sign-up pop-up covers the form. Close it in the panel, then click Continue in the sidebar.");
  }
}

/**
 * The address step's boxes the global questions would answer wrongly: "Company Name" is the
 * address's company line, not the employer's, and "Evening Phone" is a second number beside the
 * required "Daytime Phone". Both are optional.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "addressCompany", ask: [/^company name\b/], controls: ["text"], answer: () => leave() },
  { id: "eveningPhone", ask: [/^evening phone\b/], controls: ["text"], answer: () => leave() },
];

/** The password rule step 1 states, where a brand states it (see cornerstoneSignup). */
const PASSWORD_RULE = /^(?=.*\d)(?=.*[A-Z])(?=.*[a-z])(?=.*[^A-Za-z0-9]).{15,}$/;

/**
 * Frontgate, Grandin Road, Ballard Designs and Garnet Hill (Cornerstone Brands, QVC Group) run
 * one storefront app (HCL Commerce behind the "cornerstone_spark" scripts) but not one account:
 * each brand registers on its own domain under its own store id. The sign-in page's "Register"
 * tab only leads to /UserRegistrationFormView, which is opened directly. Its form has two steps
 * on one address, swapped by the page's scripts:
 *
 * 1. The email (twice; Garnet Hill copies it into the hidden second box itself) and a password
 *    twice, and the brand's email-list box, which starts ticked and is unticked.
 *    "Continue" only looks the email up: a known one gets "The email address is already
 *    registered with the website", which the global wording reads as an existing account. A new
 *    one gets step 2 once the lookup answers, with no change of address.
 * 2. "Account Information": the billing address (first name, an optional middle initial, last
 *    name, street, an optional second line, ZIP, city, state, country, a daytime phone and an
 *    optional evening one) and "same as billing address above" for the shipping address, which
 *    starts ticked and is left as it is. "Save" creates the account (UserRegistrationAdd), then
 *    saves the addresses. Where a brand checks addresses with Experian first (Frontgate does),
 *    a suggested correction opens a dialog the user answers.
 *
 * Step 1 says "By proceeding, you agree to <brand>'s General Terms of Use": there is no terms
 * box. The footer's email sign-up has a box of its own, so the scan is kept to the form. An
 * email sign-up lightbox can cover the page (Garnet Hill's, on two of three visits); it goes to
 * the user.
 *
 * Frontgate's, Grandin Road's and Ballard Designs' step 1 states the password rule ("Your new
 * case-sensitive password must contain all of the following... at least 15 characters 1 digit 1
 * uppercase letter 1 lowercase letter 1 special character"); those brands pass `passwordRule`.
 */
export function cornerstoneSignup(id: string, name: string, domain: string, options: { passwordRule?: boolean } = {}): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/UserRegistrationFormView`,
    allowedDomains: [domain],
    async fill(ctx) {
      const { cdp } = ctx;
      await cdp.waitFor("input#logonPassword, input[name=logonPassword]", 30_000);
      // It opens a few seconds after the page loads, if at all.
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline && !(await lightboxShown(cdp))) await cdp.sleep(500);
      const run = options.passwordRule ? withPasswordRule(ctx, PASSWORD_RULE, `${name} takes only passwords of 15 or more characters with a digit, an upper and a lower case letter and a special character`) : ctx;
      return fillSteps(run, {
        next: /^continue$/i,
        submit: /^save$/i,
        signUp: true,
        form: ".t-registration",
        questions: QUESTIONS,
        beforePage: closeLightbox,
        maxSteps: 4,
      });
    },
  };
}
