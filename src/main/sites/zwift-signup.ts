import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Zwift, on its own site. Its create-account page is one form: first and last name, email, the
 * password twice, date of birth, a required Terms & Conditions box (ticked) and a news box
 * (unticked if the site ticks it). "Create Account" creates the free account; a membership is
 * offered only later, never started here.
 */
export default {
  kind: "signup",
  id: "zwift-signup",
  name: "Zwift",
  startUrl: "https://www.zwift.com/create-account",
  allowedDomains: ["zwift.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="confirmPassword"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
