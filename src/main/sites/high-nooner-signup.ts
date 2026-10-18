import { declineCookies } from "../adapters/kit/cookieBanner";
import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its first-name box is labelled only by its placeholder, "Your Name *", beside "Your Last Name". */
const QUESTIONS: SiteQuestion[] = [{ id: "firstName", ask: [/^your name\b/], controls: ["text"], answer: (p) => text(p.firstName) }];

/**
 * The High Nooner (a sandwich shop, Spokane, Washington), on YourFoodOnline: its privacy dialog is
 * answered "Necessary only"; its register page asks the first and last name, email and the
 * password twice; "Register" makes the online-ordering account.
 */
export default {
  kind: "signup",
  id: "high-nooner-signup",
  name: "The High Nooner",
  startUrl: "https://www.highnooner.com/register",
  allowedDomains: ["highnooner.com"],
  category: "dining",
  async fill(ctx) {
    const form = "form#register-form";
    await ctx.cdp.waitFor(`${form} input#password_confirmation`, 30_000);
    await declineCookies(ctx.cdp, { reject: /^necessary only$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
