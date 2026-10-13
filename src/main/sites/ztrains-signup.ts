import { choice, QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its "Newsletter" question is a Yes or No pair, answered No. Its privacy box (`agree`, the form's
 * only checkbox) has no label of its own, only the words before it, so it is told by its name.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "marketingChoice", ask: [/\bnewsletter\b/, /^subscribe\b/], controls: ["radio"], answer: () => choice(/^no$/i) },
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "termsAgreement")!, ask: [/\bagree\b/, /\bprivacy policy\b/], controls: ["checkbox"] },
];

/**
 * Z Trains (Z scale model trains), on OpenCart: first and last name, email, telephone, optional fax
 * and company, the address, the password twice, a newsletter Yes or No, and "I have read and agree
 * to the Privacy Policy", ticked; "Continue" makes the account and opens "Your Account Has Been
 * Created!".
 */
export default {
  kind: "signup",
  id: "ztrains-signup",
  name: "Z Trains",
  startUrl: "https://ztrains.com/index.php?route=account/register",
  allowedDomains: ["ztrains.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    await ctx.cdp.waitFor("input#input-confirm", 30_000);
    // One page: its only button, "Continue", makes the account.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, madeText: /\byour account has been created\b/i, form: "form:has(input#input-confirm)", maxSteps: 2 });
  },
} satisfies SignupAdapter;
