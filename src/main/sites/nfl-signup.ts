import { declineCookies } from "../adapters/kit/cookieBanner";
import { leave, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The date of birth is typed into its picker here, so the filler leaves it. */
const QUESTIONS: SiteQuestion[] = [{ id: "dateOfBirth", ask: [/\bdate of birth\b/i], controls: ["text"], answer: () => leave() }];

/**
 * NFL Account, on its own sign-in (id.nfl.com): "One Account is All You Need" is one form with the
 * email, the password, first and last name, date of birth, country, an optional ZIP and the
 * language. "Create Account" creates the free account (subscriptions are optional, never started).
 * The date of birth is a MUI date picker of month, day and year sections, typed here as digits from
 * its month section, which moves on by itself.
 */
export default {
  kind: "signup",
  id: "nfl-signup",
  name: "NFL Account",
  startUrl: "https://id.nfl.com/account/sign-up",
  allowedDomains: ["nfl.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    // Its OneTrust banner covers the form until it is answered.
    await declineCookies(ctx.cdp, { oneTrust: true });
    const [y, m, d] = ctx.profile.dateOfBirth.split("-");
    if (y && m && d && (await ctx.cdp.exists('[id$="-month"].MuiPickersSectionList-sectionContent'))) {
      await ctx.cdp.click('[id$="-month"].MuiPickersSectionList-sectionContent');
      await ctx.cdp.typeKeys(`${m}${d}${y}`, 80);
      await ctx.cdp.sleep(500);
    }
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
