import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * SalesJobs.com, the sales job board, on its own ASP.NET Identity site: its register page now
 * sends on to /candidate, whose sign-up form (`#signup`, `#registerForm` before) asks the email and
 * the password twice; "Sign up" ("Register" before) creates the job-seeker account.
 */
export default {
  kind: "signup",
  id: "salesjobs-signup",
  name: "SalesJobs.com",
  startUrl: "https://www.salesjobs.com/identity/account/register",
  allowedDomains: ["salesjobs.com"],
  category: "services",
  async fill(ctx) {
    const form = "form#registerForm, form#signup";
    await ctx.cdp.waitFor(`${form} input[name="Input.ConfirmPassword"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^(register|sign up)$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
