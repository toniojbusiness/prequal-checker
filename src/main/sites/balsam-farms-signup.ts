import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional company and second address line: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "optionalBilling", ask: [/\bcompany\b/i, /\baddress line 2\b/i, /\bapartment\b/i], controls: ["text"], answer: () => leave() }];

/**
 * Balsam Farms (a farm stand and market, Amagansett, New York), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": the name, the email, one password, the address and a phone (company and the second address line left empty); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "balsam-farms-signup",
  name: "Balsam Farms",
  startUrl: "https://balsamfarms.com/my-account/",
  allowedDomains: ["balsamfarms.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
