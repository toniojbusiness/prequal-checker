import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The join form: the page also holds a find-a-reservation form with name boxes of its own. */
const FORM = 'form:has(input[name="confirmPassword"])';

const QUESTIONS: SiteQuestion[] = [
  // The phone number's optional "Select country calling code" list, a custom dropdown the site
  // sets itself: left as it is.
  { id: "phoneCountryCode", ask: [/select country calling code/], controls: ["select"], answer: () => leave() },
];

/**
 * Wyndham Rewards' "Join for Free" page is one form, every box required: first and last name,
 * country/region, postal code, phone number (its calling code left as the site sets it, see
 * QUESTIONS) and its type (Business, Home or Mobile), email, and a password twice. "Traveling for
 * Business?" is left as it is, "Subscribe to Wyndham Emails" and "Subscribe to Wyndham Text
 * Messages" are unticked where the site ticks them, and "Accept the Terms to Join Wyndham Rewards (Required)" is ticked. "Join for Free"
 * creates the free membership. The form carries no CAPTCHA; Akamai scores the page as it does
 * the rest of wyndhamhotels.com (no bot check on the load that mapped it). The Wyndham Rewards
 * Earner Card's pre-qualification is another site (wyndham-rewards.ts).
 */
export default {
  kind: "signup",
  id: "wyndham-rewards-signup",
  name: "Wyndham Rewards",
  startUrl: "https://www.wyndhamhotels.com/wyndham-rewards/join",
  allowedDomains: ["wyndhamhotels.com"],
  category: "travel",
  async fill(ctx) {
    await ctx.cdp.waitFor(FORM, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join for free$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
