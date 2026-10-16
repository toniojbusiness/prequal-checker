import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Joblist, the job search engine (Bold Limited), on its own Next.js site: "Sign Up for Joblist"
 * asks the email and the password twice, with a promotional-emails box (unticked) and the terms
 * box (ticked); "Create account" creates the account.
 */
export default {
  kind: "signup",
  id: "joblist-signup",
  name: "Joblist",
  startUrl: "https://www.joblist.com/signup",
  allowedDomains: ["joblist.com"],
  category: "services",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="passwordConfirmation"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
