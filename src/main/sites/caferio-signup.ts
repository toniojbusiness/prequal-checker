import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional birthday box keeps nothing typed into it (test run): left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "dateOfBirth", ask: [/\bbirthday\b/], controls: ["text"], answer: () => leave() }];

/**
 * Cafe Rio rewards, its own site: one sign-up form (email, name, phone, password twice, an
 * optional birthday, left empty); its create button, drawn with icon-font letters around it ("t create account
 * u"), creates the account.
 */
export default {
  kind: "signup",
  id: "caferio-signup",
  name: "Cafe Rio",
  startUrl: "https://www.caferio.com/signup",
  allowedDomains: ["caferio.com"],
  category: "dining",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="password_confirmation"]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^(t\s*)?create account(\s*u)?$/i, signUp: true, questions: QUESTIONS, form: 'form:has(input[name="password_confirmation"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
