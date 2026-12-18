import { withPasswordRule } from "../adapters/kit/password";
import { waitForBox } from "../adapters/kit/signupSteps";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Referral Code (Optional)" is left empty: the profile has none. */
const QUESTIONS: SiteQuestion[] = [{ id: "referralCode", ask: [/\breferral code\b/, /\breferral_code\b/], controls: ["text"], answer: () => leave() }];

/**
 * Grow Credit (credit builder): its onboarding's sign-up page asks the email first ("Enter your
 * email address", with an optional referral code; "Continue" there agrees to Grow Credit's and
 * Dwolla's terms and sends the email on) and then, at the same address, "Create a password", whose
 * "Continue" makes the free account. The run ends there: what follows (name, address, birth date,
 * phone, SSN, income, a bank link and a plan) is the application for the Grow Credit loan, which
 * is the user's to start. The password rule is the form's own check: 8 or more characters with a
 * lowercase letter, an uppercase letter and a number.
 */
export default {
  kind: "signup",
  id: "grow-credit-signup",
  name: "Grow Credit",
  startUrl: "https://onboarding.growcredit.com/signup",
  allowedDomains: ["growcredit.com"],
  category: "finance",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    const run = withPasswordRule(ctx, /^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).{8,}$/, "Grow Credit takes only passwords of 8 or more characters with a lowercase letter, an uppercase letter and a number");
    // Both steps end in "Continue": the password step's makes the account.
    return fillSteps(run, {
      next: /^continue$/i,
      nextOnlyIfText: /\benter your email address\b/i,
      submit: /^continue$/i,
      submitOnlyIfText: /\bcreate a password\b/i,
      signUp: true,
      questions: QUESTIONS,
      maxSteps: 3,
    });
  },
} satisfies SignupAdapter;
