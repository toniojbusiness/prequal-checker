import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * DesignerLiving (designer bedding and home), on its own site: email, the password twice and a
 * deals box the site ticks, unticked; "Create Account" makes the account and sends an activation
 * link ("Activate Link Sent"), which the run opens from Gmail.
 */
export default {
  kind: "signup",
  id: "designerliving-signup",
  name: "DesignerLiving",
  startUrl: "https://www.designerliving.com/account/register",
  allowedDomains: ["designerliving.com"],
  emailed: { from: ["designerliving.com"], link: "designerliving.com" },
  category: "retail-home",
  async fill(ctx) {
    const form = "form#register";
    await ctx.cdp.waitFor(`${form} input#ConfirmPassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
