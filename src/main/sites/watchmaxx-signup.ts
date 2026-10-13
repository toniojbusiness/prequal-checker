import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * WatchMaxx (luxury watches), on its own site: email, the password twice and a "keep me updated" box
 * the site ticks, unticked; "Submit" makes the account.
 */
export default {
  kind: "signup",
  id: "watchmaxx-signup",
  name: "WatchMaxx",
  startUrl: "https://www.watchmaxx.com/account/register",
  allowedDomains: ["watchmaxx.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    const form = "form:has(input#register_password2)";
    await ctx.cdp.waitFor(`${form} input#register_password2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
