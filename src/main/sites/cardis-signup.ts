import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="cardis_reg_website"])';

/** Its "Leave this field blank" box, a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/\bcardis_reg_website\b/], controls: ["text"], answer: () => leave() }];

/**
 * Cardi's Furniture & Mattresses, on WooCommerce: its My Account page holds the sign-in form and
 * the create form ("New to Cardi's? Create an account": name, email, password); "CREATE ACCOUNT"
 * creates the account. Its newsletter box is left unticked.
 */
export default {
  kind: "signup",
  id: "cardis-signup",
  name: "Cardi's Furniture & Mattresses",
  startUrl: "https://cardis.com/my-account/",
  allowedDomains: ["cardis.com"],
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
