import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Commonweal (the magazine of religion, politics and culture), on Drupal: its free account's
 * "Create new account" form takes the email, the password twice and first and last name. Its
 * optional "Account number" is a paid subscriber's, left empty. "Create new account" makes it;
 * subscriptions are separate.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "subscriberAccount", ask: [/account number/], controls: ["text"], answer: () => leave() }];

export default {
  kind: "signup",
  id: "commonweal-signup",
  name: "Commonweal",
  startUrl: "https://www.commonwealmagazine.org/user/register",
  allowedDomains: ["commonwealmagazine.org"],
  category: "entertainment",
  async fill(ctx) {
    // Drupal's register form, beside its log-in form.
    const form = "form#user-register-form";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create new account$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
