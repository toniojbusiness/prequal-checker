import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its hidden "Leave this field blank" box, a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/\bleave this field blank\b/i], controls: ["text"], answer: () => leave() }];

/**
 * This Is Living With Cancer (Pfizer's cancer support program), on Drupal: "Create new account"
 * asks the first and last name, the email and the password twice; "Create account" makes the free
 * account. No patient relationship is asked.
 */
export default {
  kind: "signup",
  id: "thisislivingwithcancer-signup",
  name: "This Is Living With Cancer",
  startUrl: "https://www.thisislivingwithcancer.com/user/register",
  allowedDomains: ["thisislivingwithcancer.com"],
  category: "health",
  async fill(ctx) {
    const form = "form#user-register-form";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
