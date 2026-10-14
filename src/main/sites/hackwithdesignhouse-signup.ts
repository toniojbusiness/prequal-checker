import { closeKlaviyoPopup } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Hackwith Design House (made-in-USA clothing, Minnesota), on WooCommerce. Its account page holds
 * the log-in form and, beside it, "Register": email and one password; "Register" makes the
 * account. A Klaviyo newsletter pop-up covers the form a moment after the page loads, and is
 * closed.
 */
export default {
  kind: "signup",
  id: "hackwithdesignhouse-signup",
  name: "Hackwith Design House",
  startUrl: "https://hackwithdesignhouse.com/my-account/",
  allowedDomains: ["hackwithdesignhouse.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // The pop-up shows a moment after the page loads, and not at all once closed.
    await closeKlaviyoPopup(ctx, 10_000);
    return fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^register$/i,
      signUp: true,
      form,
      maxSteps: 2,
      beforePage: async (ctx) => {
        await closeKlaviyoPopup(ctx);
      },
    });
  },
} satisfies SignupAdapter;
