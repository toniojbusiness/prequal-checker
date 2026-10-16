import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional referral number: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "referral", ask: [/\breferral\b/i], controls: ["text"], answer: () => leave() }];

/**
 * Crank Sports (e-Gel and sports nutrition, San Diego since 2001), on WordPress with an Elementor
 * register form: the first and last name, the email and a password; "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "crank-sports-signup",
  name: "Crank Sports",
  startUrl: "https://www.cranksports.com/register/",
  allowedDomains: ["cranksports.com"],
  category: "retail-food",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="form_fields[password]"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
