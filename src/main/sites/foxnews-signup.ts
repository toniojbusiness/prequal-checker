import { text, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * "Display Name" is the username question's: the profile's username, as the global question types
 * it.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "username", ask: [/\bdisplay name\b/i], controls: ["text"], answer: (p) => (p.username ? text(p.username) : null) }];

/**
 * Fox News, on its own site: a free commenting account from the email, a password, a display name
 * and the terms box (ticked). "Create Account" creates it.
 */
export default {
  kind: "signup",
  id: "foxnews-signup",
  name: "Fox News",
  startUrl: "https://my.foxnews.com/?p=create-account",
  allowedDomains: ["foxnews.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
