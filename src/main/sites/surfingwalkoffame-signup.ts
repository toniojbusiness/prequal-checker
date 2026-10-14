import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Surfing Walk of Fame (Huntington Beach's surf hall of fame shop), on WooCommerce. Its account page
 * holds the log-in form and, beside it, "Register": email and one password; "Register" makes the
 * account. The footer's mailing-list form has a button of its own, never clicked.
 */
export default {
  kind: "signup",
  id: "surfingwalkoffame-signup",
  name: "Surfing Walk of Fame",
  startUrl: "https://surfingwalkoffame.com/my-account/",
  allowedDomains: ["surfingwalkoffame.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
