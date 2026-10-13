import { leave, QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its terms box has no label of its own, only its name (`termsAndContd`), so it is told by that;
 * its optional "Professional discount" list is left empty.
 */
const QUESTIONS: SiteQuestion[] = [
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "termsAgreement")!, ask: [/\btermsandcontd\b/] },
  { id: "professionalDiscount", ask: [/^professional discount\b/, /\bprofessionaldiscount\b/], controls: ["select"], answer: () => leave() },
];

/**
 * KitchenAid (Whirlpool Corporation's appliance brand), on Whirlpool's own site: its registration
 * page takes first and last name, the email twice and the password twice, an optional professional
 * discount and the terms box, ticked; "Create an Account" makes the account. The footer's
 * newsletter box is never filled.
 */
export default {
  kind: "signup",
  id: "kitchenaid-signup",
  name: "KitchenAid",
  startUrl: "https://www.kitchenaid.com/countertop-appliances/registration",
  allowedDomains: ["kitchenaid.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[name="passwordConfirm"])';
    await ctx.cdp.waitFor(`${form} input[name="passwordConfirm"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
