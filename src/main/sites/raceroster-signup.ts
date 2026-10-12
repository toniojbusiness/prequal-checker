import { choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Do you have a Race Roster password?": a new email has none, so it creates one. */
const QUESTIONS: SiteQuestion[] = [{ id: "hasPassword", ask: [/\bdo you have a race roster password\b/i], controls: ["radio"], answer: () => choice(/^no\b/i) }];

/**
 * Race Roster (race registration), on its own site: "Let's get started" takes the email and asks
 * whether you have a password ("No, I want to create a password"), then the create-password step.
 * Its codes go by email ("receive a 6-digit code"), which Gmail types. A free account.
 */
export default {
  kind: "signup",
  id: "raceroster-signup",
  name: "Race Roster",
  startUrl: "https://raceroster.com/signin",
  allowedDomains: ["raceroster.com"],
  category: "fitness",
  emailed: { from: ["raceroster.com"] },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^(continue|next)$/i, submit: /^(create account|sign up|create password|continue)$/i, signUp: true, questions: QUESTIONS, maxSteps: 5 });
  },
} satisfies SignupAdapter;
