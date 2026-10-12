import { declineCookies } from "../adapters/kit/cookieBanner";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The optional phone is left empty: the form doesn't need it. */
const QUESTIONS: SiteQuestion[] = [{ id: "phone", ask: [/\bphone number\b/], controls: ["text"], answer: () => leave() }];

/**
 * Utrecht Art Supplies' own site (Blick's sister store, its own accounts): its register page asks
 * first and last name, email, an optional phone (left empty) and a password twice; its offers box
 * is left unticked. "CREATE ACCOUNT" makes the account. Its cookie banner is answered "REJECT ALL
 * NON-ESSENTIAL COOKIES".
 */
export default {
  kind: "signup",
  id: "utrechtart-signup",
  name: "Utrecht Art Supplies",
  startUrl: "https://www.utrechtart.com/register/",
  allowedDomains: ["utrechtart.com"],
  async fill(ctx) {
    const form = 'form:has(input[id="verify"], input[name="verify"])';
    await ctx.cdp.waitFor(form, 30_000);
    await declineCookies(ctx.cdp, { reject: /^reject all non-essential cookies$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
