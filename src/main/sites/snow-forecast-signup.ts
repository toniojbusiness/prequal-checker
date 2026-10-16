import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its hidden "Website" box (`contact_website`), a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/\bcontact_website\b/i, /^website$/i], controls: ["text"], answer: () => leave() }];

/**
 * Snow-Forecast (ski-resort snow forecasts and reports, Meteo365, the maker of Surf-Forecast and
 * Mountain-Forecast), on its own site: its sign-up form asks the email and a password; "Sign up"
 * creates the free account.
 */
export default {
  kind: "signup",
  id: "snow-forecast-signup",
  name: "Snow-Forecast",
  startUrl: "https://www.snow-forecast.com/sign_up",
  allowedDomains: ["snow-forecast.com"],
  category: "entertainment",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="user[password]"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
