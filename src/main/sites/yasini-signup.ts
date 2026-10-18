import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its salutation (one already chosen) and its "Shipping and billing address do not match." box are left as they are. */
const QUESTIONS: SiteQuestion[] = [
  { id: "salutation", ask: [/^salutation\b/], controls: ["select"], answer: () => leave() },
  { id: "differentShipping", ask: [/\bshipping and billing address do not match\b/], controls: ["checkbox"], answer: () => leave() },
];

/**
 * Yasini Jewelers (fine jewelry, Orland Park, Illinois), on Shopware 6: its register form asks a
 * salutation, the name, email, a password, the billing address and a phone (no code is texted);
 * the shipping address stays hidden, the same as billing. "Continue" makes the account. Shopware's
 * hidden surname-confirm box is a bot trap, never seen, so never filled.
 */
export default {
  kind: "signup",
  id: "yasini-signup",
  name: "Yasini Jewelers",
  startUrl: "https://www.yasini.com/account/register",
  allowedDomains: ["yasini.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    const form = "form.register-form";
    await ctx.cdp.waitFor(`${form} input#personalPassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
