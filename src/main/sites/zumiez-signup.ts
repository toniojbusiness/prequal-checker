import { fillSteps, scopeTo } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Zumiez's create-account page is one form: name, mobile number, birthday, home address, email
 * and password, and a terms box, ending in "SIGN UP". The footer's newsletter has its own email
 * box and a "SIGN UP" button too, so the scan is kept to the account form.
 */
export default {
  kind: "signup",
  id: "zumiez-signup",
  name: "Zumiez",
  startUrl: "https://www.zumiez.com/customer/account/create/",
  allowedDomains: ["zumiez.com"],
  async fill(ctx) {
    await scopeTo(ctx.cdp, "form:has(.MyAccountOverlay-SignUpButton)");
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
