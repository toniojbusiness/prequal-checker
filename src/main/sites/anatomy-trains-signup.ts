import { clickIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Anatomy Trains (myofascial anatomy courses and books), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": a username (the profile's), the email and one password, beside a "Stay updated" box (unticked); "Register" makes the account.
 * A Magnific Popup offer opens over the page and holds the keyboard: closed before each step.
 */
export default {
  kind: "signup",
  id: "anatomy-trains-signup",
  name: "Anatomy Trains",
  startUrl: "https://www.anatomytrains.com/my-account/",
  allowedDomains: ["anatomytrains.com"],
  category: "education",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^register$/i,
      signUp: true,
      form,
      maxSteps: 2,
      beforePage: async ({ cdp }) => {
        await clickIfShown(cdp, ".mfp-wrap .mfp-close", 3000);
      },
    });
  },
} satisfies SignupAdapter;
