import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its password box's pattern: 6 to 100 characters. */
const PASSWORD_RULE = /^.{6,100}$/;

/**
 * PriceCharting (video game, card and comic price guide), on its own site: email and one password;
 * "Create Account" makes the free account (its paid tiers are optional).
 */
export default {
  kind: "signup",
  id: "pricecharting-signup",
  name: "PriceCharting",
  startUrl: "https://www.pricecharting.com/create-account",
  allowedDomains: ["pricecharting.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form.js-create-account-form";
    await ctx.cdp.waitFor(`${form} input#password`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "PriceCharting takes only passwords of 6 to 100 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
