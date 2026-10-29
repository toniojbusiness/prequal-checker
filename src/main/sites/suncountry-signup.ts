import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its required preferred airport: Las Vegas (LAS), the profile's home airport. */
const QUESTIONS: SiteQuestion[] = [
  { id: "preferredAirport", ask: [/\bpreferred airport\b/], controls: ["select", "text"], answer: () => choice(/\b(las|las vegas)\b/i) },
];

/**
 * Sun Country Rewards, Sun Country Airlines' free loyalty program: the home page's "Join Today"
 * opens its "Log in / Join" panel, whose join form asks email, name, date of birth, gender,
 * preferred airport, phone and password. "Finish & Join" makes the account and closes the panel
 * (a welcome email follows, some minutes later). An email with an account is answered "Agent name
 * '...' already exists."
 */
export default {
  kind: "signup",
  id: "suncountry-signup",
  name: "Sun Country Airlines (Sun Country Rewards)",
  startUrl: "https://www.suncountry.com/",
  allowedDomains: ["suncountry.com", "contentful.com"],
  category: "travel",
  async fill(ctx) {
    // Its cookie notice has no preferences button: rejected where it offers that, else accepted.
    if (!(await clickButtonIfShown(ctx.cdp, /^(reject all|decline all)$/i, 8_000))) await clickButtonIfShown(ctx.cdp, /^(accept( all)?( cookies)?|ok|got it)$/i, 3_000);
    await clickLink(ctx.cdp, /^join today$/i, 20_000);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^finish & join$/i, signUp: true, questions: QUESTIONS, existingAccount: /\bagent name .{1,80} already exists\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
