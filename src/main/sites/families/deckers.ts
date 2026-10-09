import { closeOfferPopup } from "../../adapters/kit/overlays";
import { clickIfShown } from "../../adapters/kit/popups";
import { leave, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../../adapters/types";

/**
 * Closes what Deckers Brands' stores (UGG, HOKA, Teva) put over the form: Osano's cookie bar
 * along the bottom, closed as it is, and Attentive's text-offers pop-up a few seconds in.
 */
export async function closeDeckersPopups(ctx: AdapterContext): Promise<void> {
  await clickIfShown(ctx.cdp, "button.osano-cm-dialog__close", 3000);
  await closeOfferPopup(ctx);
}

/**
 * Focusing the phone box opens a marketing-texts box where the brand has one
 * (initializeExtendedUI in login.js shows .js-marketing-sms-opt-in), so the optional phone is left.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "optionalPhone", ask: [/dwfrm_profile_customer_phone/], controls: ["text"], answer: () => leave() }];

/**
 * UGG and HOKA (Deckers Brands) share one Salesforce storefront but not accounts: each brand
 * has its own rewards program. Its login page has a tab that shows the create-account form in
 * place of the sign-in one: first and last name, email, password, ZIP code, an optional phone
 * (left, see QUESTIONS), a required box joining the brand's free rewards program and agreeing
 * to its terms, and an email list box the site ticks itself, left ticked. The form's "Create
 * Account" creates the account. The header's own small sign-up and the footer's "Stay
 * Connected" box are other forms, never filled. DataDome checks the browser on some loads and
 * now and then asks for its slider, which goes to the user.
 */
export function deckersSignup(id: string, name: string, domain: string, loginPath: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}${loginPath}`,
    allowedDomains: [domain],
    async fill(ctx) {
      const { cdp } = ctx;
      const tab = "a.nav-link.register";
      await cdp.waitFor(tab, 30_000);
      await closeDeckersPopups(ctx);
      await cdp.click(tab);
      const form = 'form[name="dwfrm_profile"]';
      await cdp.waitFor(`${form} input[name="dwfrm_profile_customer_email"]`, 15_000);
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
    },
  };
}
