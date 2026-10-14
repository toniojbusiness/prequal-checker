import { clickLink } from "../adapters/kit/links";
import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Age:" choice is two radios, "12 or younger" and "13 or older". */
const QUESTIONS: SiteQuestion[] = [{ id: "ageBand", ask: [/^age\b/, /\b(twelveoryounger|thirteenorolder)\b/], controls: ["radio"], answer: () => choice(/^13 or older$/i) }];

/**
 * StudyStack (flashcards and study games), on its own Java site. Its home page's "Sign Up" opens
 * its sign-up box (beside a log-in form): a username (the profile's), password, age (13 or older) and email; "Sign
 * up" makes the free account.
 */
export default {
  kind: "signup",
  id: "studystack-signup",
  name: "StudyStack",
  startUrl: "https://www.studystack.com/",
  allowedDomains: ["studystack.com"],
  category: "education",
  async fill(ctx) {
    const form = "form#signUpForm";
    await clickLink(ctx.cdp, /^sign up$/i, 30_000);
    await ctx.cdp.waitFor(`${form} input#signupPassword`, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
