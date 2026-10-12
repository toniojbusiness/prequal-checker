import { closeOfferPopup } from "../../adapters/kit/overlays";
import { choice, stateName, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** A BigCommerce (Stencil) store's create form, at /login.php?action=create_account. */
const FORM = 'form[action*="save_new_account"]';

/**
 * Stencil wraps each list in its label, so a list's question reads with all its options: the
 * country list's ("... Holy See (Vatican City State) ...") read as a state's. Each is told by the
 * start of its label instead. A store's own "Send me news and special offers via email" and "...
 * via text message" questions (Yes or No) are marketing, answered No.
 */
export const BIGCOMMERCE_QUESTIONS: SiteQuestion[] = [
  { id: "country", ask: [/^(choose an? )?country\b/], controls: ["select"], answer: () => choice(/^united states$/i) },
  { id: "state", ask: [/^state\/province\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^(${p.state}|${stateName(p.state)})$`, "i")) },
  { id: "marketingChoice", ask: [/send me news and special offers via (e-?mail|text message)/], controls: ["radio"], answer: () => choice(/^no\b/i) },
];

/**
 * A BigCommerce store's sign-up: one create form of email, password twice, name, phone and
 * address (with the store's own questions, if any, which `questions` answers); "Create Account" makes the account, with that
 * store alone. An Attentive text-offers pop-up, which some stores show, is closed first.
 */
export function bigcommerceSignup(
  id: string,
  name: string,
  domain: string,
  startUrl = `https://www.${domain}/login.php?action=create_account`,
  questions: SiteQuestion[] = [],
): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: [domain],
    async fill(ctx) {
      await ctx.cdp.waitFor(`${FORM} input[type="password"]`, 30_000);
      await closeOfferPopup(ctx, 3000);
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: [...questions, ...BIGCOMMERCE_QUESTIONS], form: FORM, maxSteps: 2 });
    },
  };
}
