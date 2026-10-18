import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Website" box, a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/^website\b/], controls: ["text"], answer: () => leave() }];

/**
 * Douglas Furniture (a furniture store, Minnesota), on the EZProcessPro furniture storefront: its
 * register page's sign-up tab asks the email, the password twice, the first and last name and a
 * phone (no code is texted); "Sign up" makes the account. The sign-in tab's form is never filled.
 */
export default {
  kind: "signup",
  id: "douglas-furniture-signup",
  name: "Douglas Furniture",
  startUrl: "https://www.douglascountyfurniture.com/account/register",
  allowedDomains: ["douglascountyfurniture.com"],
  category: "retail-home",
  async fill(ctx) {
    // The page carries several copies of the sign-in and sign-up forms (tabs and pop-ups): the
    // shown sign-up one is marked and filled.
    const form = "form[data-pq-signup]";
    await ctx.cdp.waitUntil(`[...document.querySelectorAll('form[action="/Account/Register" i]')].some(f => f.getClientRects().length && f.querySelector('input[name="ConfirmPassword"]'))`, 30_000, "the sign-up form");
    await ctx.cdp.evaluate(`[...document.querySelectorAll('form[action="/Account/Register" i]')].find(f => f.getClientRects().length && f.querySelector('input[name="ConfirmPassword"]'))?.setAttribute("data-pq-signup", "")`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
