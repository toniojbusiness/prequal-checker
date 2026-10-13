import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional display name, flyer code and units and time zone lists are left as the site has them. */
const QUESTIONS: SiteQuestion[] = [
  { id: "displayName", ask: [/^display name\b/, /\bscreenname\b/], controls: ["text"], answer: () => leave() },
  { id: "flyerCode", ask: [/\bflyercode\b/, /\bflyer code\b/, /\badditional\b/], controls: ["text"], answer: () => leave() },
  { id: "units", ask: [/^default units\b/, /\bunits\b/], controls: ["select"], answer: () => leave() },
  { id: "timeZone", ask: [/^time zone\b/, /\btimezone\b/], controls: ["select"], answer: () => leave() },
];

/**
 * Brewer's Friend (home brewing recipes and brew logs), on its own site: email and one password,
 * with an optional display name and units and time zone lists; "Sign Up" makes the free account
 * (premium is optional). The page's reCAPTCHA is invisible.
 */
export default {
  kind: "signup",
  id: "brewersfriend-signup",
  name: "Brewer's Friend",
  startUrl: "https://www.brewersfriend.com/homebrew/signup",
  allowedDomains: ["brewersfriend.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#bf";
    await ctx.cdp.waitFor(`${form} input#password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
