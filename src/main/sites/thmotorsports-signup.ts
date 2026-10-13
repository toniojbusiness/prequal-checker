import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional company is left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "company", ask: [/^company( name)?\b/], controls: ["text"], answer: () => leave() }];

/**
 * THMotorsports (auto parts), on nopCommerce: first and last name, email, an optional company, a
 * newsletter box the site ticks, unticked, and the password twice; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "thmotorsports-signup",
  name: "THMotorsports",
  startUrl: "https://thmotorsports.com/register",
  allowedDomains: ["thmotorsports.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form.registration-page";
    await ctx.cdp.waitFor(`${form} input#ConfirmPassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
