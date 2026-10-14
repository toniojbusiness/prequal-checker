import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * GroupGreeting's free account (online group greeting cards): email, password, first and last
 * name and country. "Create account" makes it.
 */
export default {
  kind: "signup",
  id: "groupgreeting-signup",
  name: "GroupGreeting",
  startUrl: "https://www.groupgreeting.com/register",
  allowedDomains: ["groupgreeting.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
