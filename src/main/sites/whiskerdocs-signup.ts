import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * whiskerDocs (24/7 vet nurse advice for pet owners, Whiskers Worldwide), on Drupal: its log-in
 * page holds the Register form (`#paws-auth-registration`) below the log-in form, never filled:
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
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
