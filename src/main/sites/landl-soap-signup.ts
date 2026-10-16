import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form.woocommerce-form-register, form.register";

/**
 * LandL Soap (handcrafted all-natural soaps, Gainesville, Texas), on WooCommerce: its account
 * page's Register form (beside the log-in form, never filled) asks a username (the profile's) and
 * the email, beside a newsletter box (unticked); "Register" makes the account and emails a link to
 * set the password, which Gmail opens in the panel, and its page takes the saved one.
 */
export default {
  kind: "signup",
  id: "landl-soap-signup",
  name: "LandL Soap",
  startUrl: "https://landlsoap.com/my-account/",
  allowedDomains: ["landlsoap.com"],
  category: "retail-beauty",
  emailed: { from: ["landlsoap.com"], link: "landlsoap.com", setPassword: /^(save|set|reset)( (the )?password)?$/i },
  async fill(ctx) {
    await ctx.cdp.waitFor(`${FORM} input#reg_email`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
