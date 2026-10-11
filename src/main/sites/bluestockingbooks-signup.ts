import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const globalQuestion = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

/** The required state list has no label, only its name (state_id). */
const QUESTIONS: SiteQuestion[] = [{ ...globalQuestion("state"), ask: [/\bstate_id\b/] }];

/**
 * Bluestocking Books, on its own storefront. Its create page is one form: first and last name,
 * phone, email, the password twice, the billing country and address (for its state list see
 * QUESTIONS), and a required box accepting the Terms of Service, which is ticked. "Signup" creates the account. A hidden password box for
 * password managers is never shown, so never typed into. Its reCAPTCHA v3 scores only.
 */
export default {
  kind: "signup",
  id: "bluestockingbooks-signup",
  name: "Bluestocking Books",
  startUrl: "https://www.bluestockingbooks.com/account/create",
  allowedDomains: ["bluestockingbooks.com"],
  async fill(ctx) {
    const form = "form#menucategoriesedit";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^signup$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
