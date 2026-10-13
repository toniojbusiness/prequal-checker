import { check, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its required confirmation box has no label, only its name. */
const QUESTIONS: SiteQuestion[] = [{ id: "customerNote", ask: [/^cnfcustomernote$/], controls: ["checkbox"], answer: () => check() }];

/**
 * Rent-A-Wreck's free customer account (no password on the form; it emails the login): name,
 * address, phone, date of birth and email twice, its subscribe box left unticked and its required
 * confirmation box ticked. "Sign me up NOW!" makes it.
 */
export default {
  kind: "signup",
  id: "rentawreck-signup",
  name: "Rent-A-Wreck",
  startUrl: "https://www.rentawreck.com/customer-registration.html",
  allowedDomains: ["rentawreck.com"],
  category: "travel",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /sign me up now/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
