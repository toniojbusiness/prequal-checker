import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its password box holds 30 characters. */
const PASSWORD_RULE = /^.{1,30}$/;

/**
 * Bowling.com (bowling pro shop), on its own site: first and last name, the email twice, an
 * email-signup box the site ticks, unticked, one password and a VIP-rewards box, left unticked;
 * "Continue" makes the account.
 */
export default {
  kind: "signup",
  id: "bowling-signup",
  name: "Bowling.com",
  startUrl: "https://www.bowling.com/service/myaccount/register",
  allowedDomains: ["bowling.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = 'form[action*="handler=createaccount"]';
    await ctx.cdp.waitFor(`${form} input#txtNew_Pwd`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Bowling.com takes only passwords of up to 30 characters");
    // One page: its "Continue" makes the account.
    return fillSteps(run, { next: /(?!)/, submit: /^continue\b/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
