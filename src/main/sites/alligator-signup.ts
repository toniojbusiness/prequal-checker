import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Alligator Records (Chicago blues label and its store), on its own site: /account/register is one
 * form in two sections, "Billing Address" (first and last name, street address, an optional
 * Apt/Suite, city, state, ZIP, a contact phone (no code is sent) and the email; the country reads
 * USA, and the international boxes stay hidden) and "Account Information" (a username and the
 * password twice). Its "Create Account" button sends the form by script.
 */
export default {
  kind: "signup",
  id: "alligator-signup",
  name: "Alligator Records",
  startUrl: "https://www.alligator.com/account/register",
  allowedDomains: ["alligator.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form:has(#password2)";
    await ctx.cdp.waitFor(`${form} #password2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
