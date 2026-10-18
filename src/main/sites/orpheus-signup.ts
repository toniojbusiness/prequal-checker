import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its phone box is a number box, which takes the digits only. */
const QUESTIONS: SiteQuestion[] = [{ id: "phone", ask: [/^phone number\b/], controls: ["text"], answer: (p) => text(p.phone.replace(/\D/g, "")) }];

/**
 * Orpheus Performing Arts Treasures (classical recordings and performing-arts collectibles,
 * Boston), on its own store: its register form (beside a log-in form and a header log-in pop-up)
 * asks the full name, a phone (no code is texted), the email and a password; its button, labelled
 * "Sign In", makes the account, and the page comes back saying "Register successfully keep login."
 * Every box in it shares one id, so each label points at the first: each box is given its
 * placeholder's words instead.
 */
export default {
  kind: "signup",
  id: "orpheus-signup",
  name: "Orpheus Performing Arts Treasures",
  startUrl: "https://www.orpheusclassics.com/Base/register",
  allowedDomains: ["orpheusclassics.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form[action*="/Base/addUser"]';
    await ctx.cdp.waitFor(`${form} input[name="pwd"]`, 30_000);
    await ctx.cdp.evaluate(`document.querySelectorAll(${JSON.stringify(`${form} input[placeholder]`)}).forEach(el => { el.removeAttribute("id"); el.setAttribute("aria-label", el.placeholder); })`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign in$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2, madeText: /\bregister successfully\b/i });
  },
} satisfies SignupAdapter;
