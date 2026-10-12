import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Weather Underground's own site: first name, email, password twice and an email-list box,
 * unticked; "Sign Up" makes the account. It serves two versions of the form, whose boxes are named apart.
 */
export default {
  kind: "signup",
  id: "wunderground-signup",
  name: "Weather Underground",
  startUrl: "https://www.wunderground.com/signup",
  allowedDomains: ["wunderground.com"],
  async fill(ctx) {
    // Its two versions name their boxes apart, so the form is known by its two password boxes.
    await ctx.cdp.waitUntil(`[...document.querySelectorAll('form input[type="password"]')].filter((e) => e.offsetParent).length >= 2`, 60_000, "the sign-up form");
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
