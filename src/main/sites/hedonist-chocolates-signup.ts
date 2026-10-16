import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its hidden `hp_test` box, a trap for bots: left as it is. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/\bhp_test\b/i], controls: ["checkbox", "text"], answer: () => leave() }];

/**
 * Hedonist Artisan Chocolates (chocolates and ice cream, Rochester, New York), on its own site:
 * "Register" asks the first and last name, the email, the password twice and the terms box
 * (ticked); "Submit" creates the account.
 */
export default {
  kind: "signup",
  id: "hedonist-chocolates-signup",
  name: "Hedonist Artisan Chocolates",
  startUrl: "https://hedonistchocolates.com/account/register",
  allowedDomains: ["hedonistchocolates.com"],
  category: "retail-food",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="password_confirmation"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
