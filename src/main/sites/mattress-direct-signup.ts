import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional gender and company: left as they are. */
const QUESTIONS: SiteQuestion[] = [
  { id: "gender", ask: [/\bgender\b/i], controls: ["radio"], answer: () => leave() },
  { id: "company", ask: [/\bcompany\b/i], controls: ["text"], answer: () => leave() },
];

/**
 * Mattress Direct (mattress stores, St. Louis), on its own site: its register page asks the
 * first and last name, the email, the street address, ZIP, city and phone, and the password
 * twice, beside optional gender and company boxes and a newsletter box the site ticks
 * (unticked); "Register" creates it.
 */
export default {
  kind: "signup",
  id: "mattress-direct-signup",
  name: "Mattress Direct",
  startUrl: "https://www.stlmattressdirect.com/register?returnUrl=%2F",
  allowedDomains: ["stlmattressdirect.com"],
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="ConfirmPassword"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
