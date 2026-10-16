import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional birthday and anniversary: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "occasionDates", ask: [/\bbirthday\b/i, /\banniversary\b/i], controls: ["text", "select"], answer: () => leave() }];

/**
 * Van Scoy Diamonds (jewelry stores, Pennsylvania and North Carolina), on its own site: its
 * "Login to Checkout" page's new-account form (beside the sign-in form, never filled) asks the
 * name, the address with its county, the email, a phone, the password twice and the terms box
 * (ticked); "Submit" creates the account.
 */
export default {
  kind: "signup",
  id: "van-scoy-diamonds-signup",
  name: "Van Scoy Diamonds",
  startUrl: "https://www.vanscoydiamonds.com/login-checkout.html",
  allowedDomains: ["vanscoydiamonds.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    const form = 'form:has(input[name="bill_to_firstname"])';
    await ctx.cdp.waitFor(`${form} input[name="bill_to_firstname"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
