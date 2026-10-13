import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickLink } from "../adapters/kit/links";
import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="password2"])';

/** Its Retail or Commercial account: a retail customer's. */
const QUESTIONS: SiteQuestion[] = [{ id: "customerType", ask: [/\bcustomertypeselector\b/], controls: ["radio"], answer: () => choice(/^retail$/i) }];

/**
 * Parts Express (audio and electronics parts), on NetSuite SuiteCommerce: its home page's account
 * link opens "Log in | Register", whose register form (name, an optional company, email, Retail,
 * password twice) and its "Create Account" create the account. Its cookie banner is answered
 * "Reject All", and its offers box is left unticked.
 */
export default {
  kind: "signup",
  id: "parts-express-signup",
  name: "Parts Express",
  startUrl: "https://www.parts-express.com/",
  allowedDomains: ["parts-express.com"],
  category: "retail-electronics",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^reject all$/i, timeoutMs: 6000 });
    await clickLink(ctx.cdp, /^(log ?in|sign ?in|my account|account)$/i);
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
