import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Subscribe" newsletter question is a Yes or No pair, answered No. */
const QUESTIONS: SiteQuestion[] = [{ id: "marketingChoice", ask: [/\bnewsletter\b/, /^subscribe\b/], controls: ["radio"], answer: () => choice(/^no$/i) }];

/**
 * Chaval's OpenCart store: first and last name, email, telephone, password twice and a newsletter
 * Yes or No, with an invisible reCAPTCHA (no box); "Continue" makes the account.
 */
export default {
  kind: "signup",
  id: "chaval-signup",
  name: "Chaval",
  startUrl: "https://chavalusa.com/index.php?route=account/register",
  allowedDomains: ["chavalusa.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor("input#input-confirm", 30_000);
    // One page: its only button, "Continue", makes the account.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, form: "form:has(input#input-confirm)", maxSteps: 2 });
  },
} satisfies SignupAdapter;
