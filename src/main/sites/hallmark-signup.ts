import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "already a Crown Rewards member" box and member number are left empty. */
const QUESTIONS: SiteQuestion[] = [
  { id: "crownRewardsMember", ask: [/\biscrmember\b/, /\bcrown rewards member\b/], controls: ["checkbox"], answer: () => leave() },
  { id: "crownRewardsNumber", ask: [/\bcrnumber\b/, /\bcrown rewards (number|#)/], controls: ["text"], answer: () => leave() },
];

/**
 * Hallmark, on Salesforce Commerce Cloud. Its sign-in page's "Join today" tab shows the create form:
 * first and last name, the email twice, the password twice, an optional phone, the Crown Rewards
 * member boxes (left empty), ZIP, and an email sign-up box, unticked if the site ticks it; "Create
 * my account" makes the account.
 */
export default {
  kind: "signup",
  id: "hallmark-signup",
  name: "Hallmark",
  startUrl: "https://www.hallmark.com/login",
  allowedDomains: ["hallmark.com"],
  platform: "sfcc",
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.click("button#button-register", 30_000);
    const form = "form#registrationForm";
    await ctx.cdp.waitFor(`${form} input#dwfrm_profile_login_passwordconfirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
