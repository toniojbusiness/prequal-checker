import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its unlabelled "website" box, a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/^website$/i], controls: ["text"], answer: () => leave() }];

/**
 * Brook Mays and H&H Music moved from Magento to a store of its own (October 2026): /account/register
 * is one form with first and last name, email and a password; "Create account" makes the account.
 * The footer's newsletter email box is never filled.
 */
export default {
  kind: "signup",
  id: "brook-mays-signup",
  name: "Brook Mays",
  startUrl: "https://www.brookmays.com/account/register",
  allowedDomains: ["brookmays.com"],
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
