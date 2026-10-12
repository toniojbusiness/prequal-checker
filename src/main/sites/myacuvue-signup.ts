import { waitForBox } from "../adapters/kit/signupSteps";
import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its "Select country" list (242 countries) words the United States so that the global country
 * question's exact wording misses it ("no option fits" on both real runs): any option naming it,
 * the minor islands and the Virgin Islands aside.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "country", ask: [/\bselect country\b/], controls: ["select"], answer: () => choice(/^(?!.*\b(minor|virgin)\b).*\bunited states\b/i) }];

/**
 * MyACUVUE (Johnson & Johnson contact lens rewards), on its Okta sign-in (login.acuvue.com):
 * "Create an account" with the first and last name, email, phone, country and a password. "Sign up"
 * creates the free rewards account.
 */
export default {
  kind: "signup",
  id: "myacuvue-signup",
  name: "MyACUVUE",
  startUrl: "https://app.myacuvue.com/login?isRegistering=true",
  allowedDomains: ["myacuvue.com", "acuvue.com"],
  category: "vision",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
