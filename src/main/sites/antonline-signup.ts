import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional account type (personal by default), company and documents upload: left as they are. */
const QUESTIONS: SiteQuestion[] = [
  { id: "accountType", ask: [/\baccount type\b/i], controls: ["select", "radio"], answer: () => leave() },
  { id: "company", ask: [/\bcompany\b/i], controls: ["text"], answer: () => leave() },
];

/**
 * ANTOnline (Atlanta Network Technologies, electronics and appliances since 1995), on its own
 * site: the register page's create form asks the first and last name, the email twice and the
 * password twice, beside optional company, phone and address boxes, which are filled where the
 * profile has them; "Create Account" creates it. The sign-in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "antonline-signup",
  name: "ANTOnline",
  startUrl: "https://www.antonline.com/customer/register",
  allowedDomains: ["antonline.com"],
  category: "retail-electronics",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="password-confirm"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
