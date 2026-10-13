import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional company is left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "company", ask: [/^company\b/], controls: ["text"], answer: () => leave() }];

/**
 * Seek Outside (US-made backpacks and tents), on its own site: first and last name, email, the
 * password twice, a phone (it sends no code), the address with country United States, and "I agree
 * to the Privacy Policy", ticked; "Create account" makes the account.
 */
export default {
  kind: "signup",
  id: "seekoutside-signup",
  name: "Seek Outside",
  startUrl: "https://seekoutside.com/register/",
  allowedDomains: ["seekoutside.com"],
  category: "retail-sports",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"][minlength="8"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account(\s+create account)*$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
