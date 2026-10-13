import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Annual Catalog?" question (a Yes or No pair, Yes picked) mails a printed catalog: answered No. */
const QUESTIONS: SiteQuestion[] = [{ id: "annualCatalog", ask: [/^annual catalog\b/, /\bcustomer_attribute_1\b/], controls: ["radio"], answer: () => choice(/^no$/i) }];

/**
 * Mepps (fishing lures), on its own nopCommerce store: name, email, address (its state list
 * loads once the country is picked), phone, the catalog question and the password twice;
 * "Register" makes the store account.
 */
export default {
  kind: "signup",
  id: "mepps-signup",
  name: "Mepps",
  startUrl: "https://store.mepps.com/register",
  allowedDomains: ["mepps.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form:has(#register-button)";
    await ctx.cdp.waitFor(`${form} input#ConfirmPassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register\W*$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
