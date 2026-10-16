import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional birth month and day: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "birthMonthDay", ask: [/\bbirth ?(month|day)\b/i, /^(month|day)$/i], controls: ["select", "text"], answer: () => leave() }];

/**
 * Americana Manhasset (a luxury shopping center, Manhasset, New York; free shopper account), on
 * its own site: the register form (beside the log-in form and the newsletter sign-up, neither
 * filled) asks the first and last name, the email and a password, an optional birthday and a
 * mailing-list box (unticked), and the required privacy-policy box (ticked); "Register" creates it.
 */
export default {
  kind: "signup",
  id: "americana-manhasset-signup",
  name: "Americana Manhasset",
  startUrl: "https://www.americanamanhasset.com/register/",
  allowedDomains: ["americanamanhasset.com"],
  category: "retail-general",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="accept_privacy_policy"]', 30_000);
    const form = 'form:has(input[name="accept_privacy_policy"])';
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
