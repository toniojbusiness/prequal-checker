import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Company Website" box, a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/^company website\b/, /\bcompany_website\b/], controls: ["text"], answer: () => leave() }];

/**
 * Montaage Furniture & Rugs (handmade and machine-made rugs and furniture, New Jersey), on its own
 * store: its create page asks the first and last name, email, an optional phone and the password
 * twice (its second box labelled for the filler); "Create Account" makes the account ("Your account
 * has been created. Please verify your email address before signing in."), which waits for the link
 * it emails.
 */
export default {
  kind: "signup",
  id: "montaage-signup",
  name: "Montaage Furniture & Rugs",
  startUrl: "https://www.montaageinc.com/user/register",
  allowedDomains: ["montaageinc.com"],
  category: "retail-home",
  asks: ["emailed-link"],
  async fill(ctx) {
    const form = 'form[action*="/user/register"]';
    await ctx.cdp.waitFor(`${form} input[name="confirm_password"]`, 30_000);
    // Its second password box reads as nothing to the filler: it is given its label's words.
    await ctx.cdp.evaluate(`document.querySelector('input[name="confirm_password"]')?.setAttribute("aria-label", "Confirm password")`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
