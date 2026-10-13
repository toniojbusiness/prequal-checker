import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Quilting Daily (Golden Peak Media's quilting site), on WooCommerce. Its account page holds the
 * log-in form and, beside it, "Register": a username (the profile's), email and one password;
 * "Register" makes the free account ("A confirmation email has been dispatched to authenticate
 * your account"), and the run opens the link it emails from Gmail. The page's reCAPTCHA is
 * invisible.
 */
export default {
  kind: "signup",
  id: "quiltingdaily-signup",
  name: "Quilting Daily",
  startUrl: "https://www.quiltingdaily.com/my-account/",
  allowedDomains: ["quiltingdaily.com"],
  emailed: { from: ["quiltingdaily.com", "goldenpeakmedia.com"], link: "quiltingdaily.com" },
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    await declineCookies(ctx.cdp);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
