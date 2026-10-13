import { choice, QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its "Newsletter" question is a Yes or No pair, answered No. Its privacy box (`agree`) has no label
 * of its own, so it is told by its name.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "marketingChoice", ask: [/\bnewsletter\b/, /^subscribe\b/], controls: ["radio"], answer: () => choice(/^no$/i) },
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "termsAgreement")!, ask: [/\bagree\b/, /\bprivacy policy\b/], controls: ["checkbox"] },
];

/**
 * Hayats (computers, networking and electronics), on OpenCart: first and last name, email, phone
 * (it sends no code), the password twice, a newsletter Yes or No and "I have read and agree to the
 * Privacy Policy", ticked; "Create an Account" makes the account.
 */
export default {
  kind: "signup",
  id: "hayatspro-signup",
  name: "Hayats",
  startUrl: "https://www.hayatspro.com/index.php?route=account/register",
  allowedDomains: ["hayatspro.com"],
  category: "retail-electronics",
  async fill(ctx) {
    await ctx.cdp.waitFor("input#input-confirm", 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, questions: QUESTIONS, madeText: /\byour account has been created\b/i, form: "form:has(input#input-confirm)", maxSteps: 2 });
  },
} satisfies SignupAdapter;
