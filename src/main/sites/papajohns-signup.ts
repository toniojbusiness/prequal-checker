import { declineCookies } from "../adapters/kit/cookieBanner";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The optional phone is left empty: it is what the form's text-deals box sends to. */
const QUESTIONS: SiteQuestion[] = [{ id: "phone", ask: [/\bphone number\b/], controls: ["text"], answer: () => leave() }];

/**
 * Papa John's own site (Papa Rewards): its create-account page asks first and last name, email,
 * an optional phone (left empty) with its country, a password and an optional birth month and day;
 * the text-deals box is left unticked. "Create Account" makes the account. Its cookie banner is
 * answered "Only Required".
 */
export default {
  kind: "signup",
  id: "papajohns-signup",
  name: "Papa John's",
  startUrl: "https://www.papajohns.com/order/create-account",
  allowedDomains: ["papajohns.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    await declineCookies(ctx.cdp, { reject: /^only required$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
