import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its hidden "Website URL" box, a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/\bwebsite( url)?\b/i], controls: ["text"], answer: () => leave() }];

/**
 * Rivithead (gothic clothing, platform boots and accessories, Sacramento), on its own site: the
 * create form (posting to create-account.php, beside the sign-in form, never filled) asks the first
 * and last name, the email and the password twice, beside a subscribe box (unticked); "Create
 * Account" creates it.
 */
export default {
  kind: "signup",
  id: "rivithead-signup",
  name: "Rivithead",
  startUrl: "https://www.rivithead.com/create-account",
  allowedDomains: ["rivithead.com"],
  category: "retail-apparel",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="passwordagain"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
