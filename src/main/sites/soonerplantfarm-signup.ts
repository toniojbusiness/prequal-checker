import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its password label points at a box id ("pass") that isn't there, so the box is known by its name, pw. */
const QUESTIONS: SiteQuestion[] = [
  {
    id: "accountPassword",
    ask: [/\bpw\b/],
    controls: ["text"],
    answer: (p, f) => (p.accountPassword && f.inputType === "password" ? text(p.accountPassword) : null),
  },
];

/**
 * Sooner Plant Farm (nursery plants, shrubs and trees, Park Hill, Oklahoma), on its own ColdFusion
 * site. Its account page holds "New Customers" (first and last name, email and the password twice)
 * above the "Registered Customers" log-in form; both forms share one id, so the create form is
 * known by its button. "Create My Free Account" makes the account.
 */
export default {
  kind: "signup",
  id: "soonerplantfarm-signup",
  name: "Sooner Plant Farm",
  startUrl: "https://www.soonerplantfarm.com/My-Account",
  allowedDomains: ["soonerplantfarm.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(button[name="isCreate"])';
    await ctx.cdp.waitFor(`${form} input[name="pwConfirm"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my free account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
