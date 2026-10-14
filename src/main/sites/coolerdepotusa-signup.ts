import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The site's password rule, from its boxes (minlength 6, maxlength 12): 6 to 12 characters. */
const PASSWORD_RULE = /^.{6,12}$/;

/**
 * CoolerDepot USA (refrigerators, freezers and beverage coolers, City of Industry, California), on
 * its own site: /members/register asks the email and the password twice; its "Register" (a script
 * button) creates the account. The boxes' show-password buttons are never clicked.
 */
export default {
  kind: "signup",
  id: "coolerdepotusa-signup",
  name: "CoolerDepot USA",
  startUrl: "https://www.coolerdepotusa.com/members/register",
  allowedDomains: ["coolerdepotusa.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form#frm-member-register";
    await ctx.cdp.waitFor(`${form} #txt_password_confirm`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "CoolerDepot USA takes only passwords of 6 to 12 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
