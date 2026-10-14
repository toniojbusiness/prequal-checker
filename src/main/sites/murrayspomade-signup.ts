import { check, choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its newsletter radios, answered No, and OpenCart's privacy box (named agree, beside "I have read and agree to the Privacy Policy"), ticked. */
const QUESTIONS: SiteQuestion[] = [
  { id: "newsletter", ask: [/\bnewsletter\b/], controls: ["radio"], answer: () => choice(/^no$/i) },
  { id: "privacy", ask: [/\bagree\b|\bprivacy policy\b/], controls: ["checkbox"], answer: () => check() },
];

/** Murray's Pomade, on OpenCart: its register page asks the name, email, phone, address and the password twice, with fax, company and address 2 left empty and its privacy box ticked; "Continue" creates the account. */
export default {
  kind: "signup",
  id: "murrayspomade-signup",
  name: "Murray's Pomade",
  startUrl: "https://www.murrayspomade.com/index.php?route=account/register",
  allowedDomains: ["murrayspomade.com"],
  category: "retail-beauty",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
