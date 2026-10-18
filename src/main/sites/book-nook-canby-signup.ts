import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its hidden "website" box, a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/^website\b/], controls: ["text"], answer: () => leave() }];

/**
 * The Book Nook (an independent bookstore, Canby, Oregon), on its own site: its register page asks
 * the name, email and the password twice; "Create account" makes the account.
 */
export default {
  kind: "signup",
  id: "book-nook-canby-signup",
  name: "The Book Nook",
  startUrl: "https://booknookcanby.com/register",
  allowedDomains: ["booknookcanby.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form[action="/register"]';
    await ctx.cdp.waitFor(`${form} input[name="confirm_password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
