import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * GradeSaver (study guides), on its own Rails site. Its register page holds two log-in forms and
 * the sign-up form: first and last name, email, password and an updates box (left unticked);
 * "Sign Up" makes the free account.
 */
export default {
  kind: "signup",
  id: "gradesaver-signup",
  name: "GradeSaver",
  startUrl: "https://www.gradesaver.com/register",
  allowedDomains: ["gradesaver.com"],
  category: "education",
  async fill(ctx) {
    const form = "form#new_user.js--formSignUp";
    await ctx.cdp.waitFor(`${form} input[name="user[first_name]"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
