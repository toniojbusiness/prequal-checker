import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * whiskerDocs (24/7 vet nurse advice for pet owners, Whiskers Worldwide), on Drupal: its log-in
 * page holds the Register form (`#paws-auth-registration`), shown by its "I want to create an
 * account" tab, beside the log-in form, never filled:
 * first and last name, email, ZIP, the password twice and the terms box (ticked); "Register"
 * creates the free account.
 */
export default {
  kind: "signup",
  id: "whiskerdocs-signup",
  name: "whiskerDocs",
  startUrl: "https://www.whiskerdocs.com/members/login",
  allowedDomains: ["whiskerdocs.com"],
  category: "pets",
  async fill(ctx) {
    const form = "form#paws-auth-registration";
    await ctx.cdp.waitFor("form#user-login", 30_000);
    if (!(await ctx.cdp.exists(`${form} input[type="password"]`))) await clickLink(ctx.cdp, /^i want to create an account$/i);
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
