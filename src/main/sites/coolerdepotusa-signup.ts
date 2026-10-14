import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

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
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
