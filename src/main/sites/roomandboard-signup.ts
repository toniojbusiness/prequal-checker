import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its password rule: 6 or more characters. */
const PASSWORD_RULE = /^.{6,}$/;

/**
 * Room & Board (modern furniture), on its own site: "Create an Account" takes the email, one password,
 * the ZIP and an email-updates box, unticked if the site ticks it; "Submit" makes the account.
 */
export default {
  kind: "signup",
  id: "roomandboard-signup",
  name: "Room & Board",
  startUrl: "https://www.roomandboard.com/account/create",
  allowedDomains: ["roomandboard.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Room & Board takes only passwords of 6 or more characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
