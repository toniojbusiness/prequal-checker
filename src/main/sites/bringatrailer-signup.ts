import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its bidding box (bidding needs a card later) and its where-did-you-hear list, left as they come. */
const QUESTIONS: SiteQuestion[] = [
  { id: "bidding", ask: [/\bability to bid\b/], controls: ["checkbox"], answer: () => leave() },
  { id: "referral", ask: [/\bwhere did you hear\b|\bhow did you hear\b/], controls: ["select"], answer: () => leave() },
];

/** Bring a Trailer (classic-car auctions), on its own site: its register page asks the email, a username, the password twice, the name and the country, with its subscription boxes left unticked; "Register" creates the account. */
export default {
  kind: "signup",
  id: "bringatrailer-signup",
  name: "Bring a Trailer",
  startUrl: "https://bringatrailer.com/account/register/",
  allowedDomains: ["bringatrailer.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
