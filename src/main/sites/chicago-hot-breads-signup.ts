import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional address boxes are left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "optionalAddress", ask: [/^(state|city|postcode|address [12])\b/], controls: ["text", "select"], answer: () => leave() }];

/**
 * Chicago Hot Breads (a bakery, Chicago area; online orders), on its own site: its register page
 * asks the first and last name, email, a phone (no code is texted) and the password twice, with an
 * optional address (left empty); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "chicago-hot-breads-signup",
  name: "Chicago Hot Breads",
  startUrl: "https://www.chicagohotbreads.com/register",
  allowedDomains: ["chicagohotbreads.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has(input#password-confirm)';
    await ctx.cdp.waitFor(`${form} input#password-confirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
