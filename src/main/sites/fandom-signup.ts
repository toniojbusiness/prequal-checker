import { text, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Whole years since the date of birth (YYYY-MM-DD), today. */
function age(dateOfBirth: string): number {
  const [y = 0, m = 0, d = 0] = dateOfBirth.split("-").map(Number);
  const now = new Date();
  return now.getFullYear() - y - (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d) ? 1 : 0);
}

/** "How old are you?", a number box, answered from the date of birth. */
const QUESTIONS: SiteQuestion[] = [{ id: "age", ask: [/\bhow old are you\b/i], controls: ["text"], answer: (p) => (p.dateOfBirth ? text(String(age(p.dateOfBirth))) : null) }];

/**
 * Fandom, on its own sign-in (auth.fandom.com): "Join Fandom Today" is one form with the email, a
 * username, the password, the age (from the date of birth), an email box (unticked) and the terms
 * box (ticked). "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "fandom-signup",
  name: "Fandom",
  startUrl: "https://auth.fandom.com/register",
  allowedDomains: ["fandom.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
