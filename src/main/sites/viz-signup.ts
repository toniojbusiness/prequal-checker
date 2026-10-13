import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its anime and manga interest boxes and "remember me" are left as the site has them. */
const QUESTIONS: SiteQuestion[] = [
  { id: "vizInterests", ask: [/^interested in\b/], controls: ["checkbox"], answer: () => leave() },
  { id: "rememberMe", ask: [/\bremember\b/], controls: ["checkbox"], answer: () => leave() },
];

/**
 * VIZ Media (manga and anime), on its own site. Its account page holds the sign-in form and, beside
 * it, the sign-up form: a username (the profile's), email, one password and the birthday as month,
 * day and year lists, with interest boxes left as they are; "Sign up" makes the account.
 */
export default {
  kind: "signup",
  id: "viz-signup",
  name: "VIZ Media",
  startUrl: "https://www.viz.com/account",
  allowedDomains: ["viz.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#signup_form";
    await ctx.cdp.waitFor(`${form} input[name="pass"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
