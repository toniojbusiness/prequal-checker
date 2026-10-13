import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The 5 Love Languages' free account (quiz results and store): first name, email and password
 * twice, its privacy box ticked and its weekly-suggestions box left unticked. "Create" makes it.
 */
export default {
  kind: "signup",
  id: "fivelovelanguages-signup",
  name: "The 5 Love Languages",
  startUrl: "https://5lovelanguages.com/register/",
  allowedDomains: ["5lovelanguages.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
