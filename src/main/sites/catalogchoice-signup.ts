import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const globalQuestion = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

/** Its one name box (the full name) has no label the global questions read ("Name can't be blank" when left). */
const QUESTIONS: SiteQuestion[] = [{ ...globalQuestion("fullName"), ask: [/(^|\| )name( \||$)/, /\[name\]/] }];

/**
 * Catalog Choice's free account (the nonprofit that stops unwanted catalogs and mail): email, name
 * and password twice. "Sign up" makes it.
 */
export default {
  kind: "signup",
  id: "catalogchoice-signup",
  name: "Catalog Choice",
  startUrl: "https://www.catalogchoice.org/signup",
  allowedDomains: ["catalogchoice.org"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[type="password"])', questions: QUESTIONS, existingAccount: /\blooks like you already have a catalog choice account\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
