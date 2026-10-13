import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const globalQuestion = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

/** Its date of birth is Month, Day and Year lists, named only "month", "day" and "year". */
const QUESTIONS: SiteQuestion[] = [
  { ...globalQuestion("birthMonth"), ask: [/\| month \| month$/], controls: ["select"] },
  { ...globalQuestion("birthDay"), ask: [/\| day \| day$/], controls: ["select"] },
  { ...globalQuestion("birthYear"), ask: [/\| year \| year$/], controls: ["select"] },
];

/**
 * C Rewards, Celebration! Cinema's free rewards account: first and last name, email, phone, birth
 * date and password twice, its email and text boxes left unticked and its terms box ticked. "Sign
 * Up" makes it.
 */
export default {
  kind: "signup",
  id: "celebrationcinema-signup",
  name: "Celebration Cinema (C Rewards)",
  startUrl: "https://www.celebrationcinema.com/crewards/sign-up",
  allowedDomains: ["celebrationcinema.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[type="password"])', questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
