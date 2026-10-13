import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its password box holds 20 characters. */
const PASSWORD_RULE = /^.{1,20}$/;

/**
 * Buggies Unlimited (golf cart parts), on its own site: email, one password, an email-offers box
 * the site ticks, unticked, then name, address, country and optional phones; "Create Account" makes
 * the account.
 */
export default {
  kind: "signup",
  id: "buggiesunlimited-signup",
  name: "Buggies Unlimited",
  startUrl: "https://www.buggiesunlimited.com/newCustomer.asp",
  allowedDomains: ["buggiesunlimited.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = 'form[name="newCustomer"]';
    await ctx.cdp.waitFor(`${form} input[name="Password"]`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Buggies Unlimited takes only passwords of up to 20 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
