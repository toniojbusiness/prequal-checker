import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional company is left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "company", ask: [/^company\b/], controls: ["text"], answer: () => leave() }];

/**
 * Rick Hinderer Knives (knives), on its own site: first and last name, email, one password, a phone
 * (required; it sends no code) and an optional company; "Create" makes the account. The footer's
 * newsletter form is never filled.
 */
export default {
  kind: "signup",
  id: "rickhindererknives-signup",
  name: "Rick Hinderer Knives",
  startUrl: "https://www.rickhindererknives.com/sign-up/",
  allowedDomains: ["rickhindererknives.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = 'form:has(input[name="password"]):has(input[name="firstname"])';
    await ctx.cdp.waitFor(`${form} input[name="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
