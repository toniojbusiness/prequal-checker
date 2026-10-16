import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional gender and company: left as they are. */
const QUESTIONS: SiteQuestion[] = [
  { id: "gender", ask: [/\bgender\b/i], controls: ["radio"], answer: () => leave() },
  { id: "company", ask: [/\bcompany\b/i], controls: ["text"], answer: () => leave() },
];

/**
 * Nuthouse Hardware (a hardware, paint and housewares store, New York City), on its own site: its
 * register page asks the first and last name, the email and the password twice, beside optional
 * gender and company boxes and a newsletter box the site ticks (unticked); "Register" creates it.
 */
export default {
  kind: "signup",
  id: "nuthouse-hardware-signup",
  name: "Nuthouse Hardware",
  startUrl: "https://www.nuthousehardware.com/register?returnUrl=%2F",
  allowedDomains: ["nuthousehardware.com"],
  category: "retail-tools",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="ConfirmPassword"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
