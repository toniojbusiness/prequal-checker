import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/** The site's password rule ("Password must be between 7-30 characters"). */
const PASSWORD_RULE = /^.{7,30}$/;

/**
 * The Seabourn Club box reads like a terms agreement ("I have read and agree to the Seabourn's
 * Club Terms & Conditions"), but it enrolls in the loyalty program and the account doesn't need
 * it: the site's code sends it only when ticked. It is left as it is. Its label has non-breaking
 * spaces around "Seabourn Club".
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "loyaltyEnrollment", ask: [/\bagree to enroll in the\sseabourn club\b/], controls: ["checkbox"], answer: () => leave() },
];

/**
 * Seabourn runs Carnival Corp.'s site platform, so its sign-up is Holland America's: the sign-in
 * page's "Sign up" opens one registration page (legal name, an optional booking number, birth
 * month, day and year, country, ZIP, email and password), ending in SUBMIT, which creates the
 * account. No booking is needed. Its optional Seabourn Club enrollment box is left unticked, and
 * its promotional emails box comes ticked and is left as the site has it: unticking it is the
 * user's choice. The cookie banner is declined.
 */
export default {
  kind: "signup",
  id: "seabourn-signup",
  name: "Seabourn",
  startUrl: "https://www.seabourn.com/en/us/plan-a-cruise/post-booking/registration",
  allowedDomains: ["seabourn.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp);
    await ctx.cdp.waitFor('input[name="firstName"]', 30_000);
    // The site takes only passwords of 7 to 30 characters; another saved one would be refused,
    // so the user picks one for this site.
    const fits = PASSWORD_RULE.test(ctx.profile.accountPassword);
    if (!fits) ctx.log("Seabourn takes only passwords of 7 to 30 characters, and your saved password isn't one, so choose one for this site");
    const run = fits ? ctx : { ...ctx, profile: { ...ctx.profile, accountPassword: "" } };
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^submit$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
