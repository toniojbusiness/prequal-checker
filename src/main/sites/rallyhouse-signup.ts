import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Rally House, on its own Miva storefront. Its customer-login page holds the sign-in forms and,
 * beside them, "Create Customer Account": first and last name, email, password and an
 * email-communications box (unticked if the site ticks it). "Create My Account" creates the
 * account. The page's reCAPTCHA is invisible.
 */
export default {
  kind: "signup",
  id: "rallyhouse-signup",
  name: "Rally House",
  startUrl: "https://www.rallyhouse.com/customer-login",
  allowedDomains: ["rallyhouse.com"],
  async fill(ctx) {
    const form = "form:has(#l-Create_Customer_Password)";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
