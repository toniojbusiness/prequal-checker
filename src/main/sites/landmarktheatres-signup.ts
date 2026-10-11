import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickIfShown } from "../adapters/kit/popups";

/**
 * Its required "My Preferred Theatre" lists Landmark's cinemas, none in Nevada: a harmless
 * preference, so the first one listed is picked.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "preferredTheatre", ask: [/^my preferred theatre\b/, /preferredcinemaid/], controls: ["select"], answer: () => choice({ test: (o) => o.trim() !== "" }) },
];

/**
 * Landmark Theatres' own site (its loyalty program): email twice, names, birth date, ZIP, mobile,
 * preferred cinema, password twice, a newsletter box, unticked, and a terms box; "Create Account"
 * makes it.
 */
export default {
  kind: "signup",
  id: "landmarktheatres-signup",
  name: "Landmark Theatres",
  startUrl: "https://www.landmarktheatres.com/sign-up/",
  allowedDomains: ["landmarktheatres.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#loyalty-zip-code', 30_000);
    // Its Didomi cookie notice covers the newsletter box until answered.
    await clickIfShown(ctx.cdp, "#didomi-notice-disagree-button", 8000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form: 'form:has(input#loyalty-zip-code)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
