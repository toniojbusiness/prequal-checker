import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * PaperCity Magazine (Texas luxury lifestyle magazine), on WooCommerce. Its account page shows the
 * log-in form; its "Register" tab shows the register form instead: email, one password and the three "PC Daily"
 * newsletter boxes for Dallas, Houston and Fort Worth (left unticked); "Create Account" makes the
 * free reader account.
 */
export default {
  kind: "signup",
  id: "papercitymag-signup",
  name: "PaperCity Magazine",
  startUrl: "https://www.papercitymag.com/my-account/",
  allowedDomains: ["papercitymag.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.rs-form-register";
    await ctx.cdp.click('span.tab-nav[data-tab="register"]', 30_000);
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
