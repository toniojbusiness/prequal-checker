import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Join our newsletter? Pick your interests below (optional)": no interests, so no newsletter. */
const QUESTIONS: SiteQuestion[] = [{ id: "newsletterInterests", ask: [/\bfrmsignup_groups\b/], controls: ["select"], answer: () => leave() }];

/**
 * Oldies.com (movies, TV and music on disc), on its own storefront. Its sign-up page is one form:
 * first and last name, email, the password twice and the optional newsletter interests (left, see
 * QUESTIONS). "Create account" creates the account.
 */
export default {
  kind: "signup",
  id: "oldies-signup",
  name: "Oldies.com",
  startUrl: "https://www.oldies.com/sign-in/signup.cfm",
  allowedDomains: ["oldies.com"],
  async fill(ctx) {
    const form = "form#frmSignUp";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
