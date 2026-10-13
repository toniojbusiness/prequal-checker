import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its customer type, a private customer rather than a business. */
const QUESTIONS: SiteQuestion[] = [{ id: "customerType", ask: [/\bcustomer type\b/], controls: ["select", "radio"], answer: () => choice(/^private$/i) }];

/** East Hampton Gardens (garden, home and gifts), on Lightspeed eCom: its register page asks the name, email, customer type, phone, address and password twice, with a required terms box (ticked) and a newsletter box (left unticked); "Register" creates the account. */
export default {
  kind: "signup",
  id: "easthamptongardens-signup",
  name: "East Hampton Gardens",
  startUrl: "https://www.easthamptongardens.com/account/register/",
  allowedDomains: ["easthamptongardens.com"],
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form:has(input[type="password"])', questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
