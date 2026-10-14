import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Smart Gardener (Green Living Solution's free garden planner), on Rails. Its sign-up page is one
 * form: email, a password and the Terms of Service box (ticked); "Create My Account" makes the free
 * account and emails a confirmation.
 */
export default {
  kind: "signup",
  id: "smartgardener-signup",
  name: "Smart Gardener",
  startUrl: "https://www.smartgardener.com/signup",
  allowedDomains: ["smartgardener.com"],
  category: "services",
  async fill(ctx) {
    const form = 'form#new_user[action="/users"]';
    await ctx.cdp.waitFor(`${form} input#user_user_account_attributes_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
