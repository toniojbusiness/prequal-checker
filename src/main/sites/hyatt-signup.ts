import { declineCookies } from "../adapters/kit/cookieBanner";
import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const QUESTIONS: SiteQuestion[] = [
  // "Country / Region", named "countryCode", which the global questions take for a phone's.
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "country")!, ask: [/^\* required country \/ region\b/], controls: ["select"] },
];

/** The site's reply for an email that has an account. */
const EXISTING_ACCOUNT = /\byou['’]?re already a world of hyatt member\b/i;

/**
 * World of Hyatt's "Join World of Hyatt" page (hyatt.com/member/en-US/enroll) is one form: an
 * optional prefix and suffix (left), given and last name, email, country/region (see QUESTIONS),
 * state, and a password, then "JOIN NOW", which creates the account and stays greyed out until
 * the form is complete. Its password rule is a strength meter (zxcvbn, and a check against
 * known breached passwords) rather than a pattern, so a saved password it rates weak keeps
 * "JOIN NOW" greyed out, and the run hands the page to the user to choose a stronger one. "By joining, you are
 * agreeing to the World of Hyatt Terms & Conditions" has no box; China's and Korea's consent
 * boxes show only for those countries. Kasada guards the site's calls (invisibly; none of its
 * challenges showed on 3 loads). The cookie banner is declined where it shows.
 */
export default {
  kind: "signup",
  id: "hyatt-signup",
  name: "World of Hyatt",
  startUrl: "https://www.hyatt.com/member/en-US/enroll",
  allowedDomains: ["hyatt.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^reject$/i });
    // One page: "JOIN NOW" creates the account.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^join now$/i,
      signUp: true,
      questions: QUESTIONS,
      existingAccount: EXISTING_ACCOUNT,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
