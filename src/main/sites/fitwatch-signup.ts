import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its hidden "d0ntf1llth1s1n" box, a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/d0ntf1llth1s1n/i], controls: ["text"], answer: () => leave() }];

/**
 * FitWatch (a free calorie counter and fitness calculators), on its own site: the register page's
 * form (posting to /register; the log-in pop-up's form is never filled) asks the email, a username
 * (the profile's) and the password twice, beside a newsletter box (unticked); "Register" creates
 * the account.
 */
export default {
  kind: "signup",
  id: "fitwatch-signup",
  name: "FitWatch",
  startUrl: "https://www.fitwatch.com/users/register",
  allowedDomains: ["fitwatch.com"],
  category: "fitness",
  async fill(ctx) {
    const form = 'form[action$="/register"]';
    await ctx.cdp.waitFor(`${form} input[name="confirm_password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
