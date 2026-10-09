import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/** Express's country list puts a flag before each name ("🇺🇸 United States"). */
const QUESTIONS: SiteQuestion[] = [
  { id: "country", ask: [/^country\b/], controls: ["select"], answer: () => choice(/^\W*united states$/i) },
];

/**
 * Express's register page is one form: email, first and last name, a password and a country,
 * ending in "CREATE ACCOUNT", greyed out until the form is complete. Creating the account joins
 * Express Insider and agrees to its terms by the click itself; there is no terms box. The form's
 * "SIGN IN" button switches to signing in and is never clicked. The modal cookie banner, which
 * hides the form until answered, is answered with "LIMIT".
 */
export default {
  kind: "signup",
  id: "express-signup",
  name: "Express",
  startUrl: "https://www.express.com/register",
  allowedDomains: ["express.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^limit$/i, timeoutMs: 15_000 });
    await ctx.cdp.waitFor('input[name="firstname"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form: 'form:has(input[name="firstname"])',
      questions: QUESTIONS,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
