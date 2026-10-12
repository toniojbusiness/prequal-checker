import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Recreation.gov (federal campsite and permit reservations), on its own site: "Create a New
 * Account" with the first and last name, email, mobile phone and an email opt-in (unticked), under
 * a reCAPTCHA notice (no box). Its button creates the free account; a confirmation link is emailed,
 * which Gmail opens.
 */
export default {
  kind: "signup",
  id: "recreationgov-signup",
  name: "Recreation.gov",
  startUrl: "https://www.recreation.gov/sign-up",
  allowedDomains: ["recreation.gov"],
  category: "travel",
  emailed: { from: ["recreation.gov"], link: "recreation.gov" },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^(create account|sign up|create an account)$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
