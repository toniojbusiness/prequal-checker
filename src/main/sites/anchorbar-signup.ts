import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Anchor Bar (restaurants, Buffalo NY), on WooCommerce: its My account page has the log-in form
 * (never filled) beside the Register form, which takes the email, under an invisible reCAPTCHA
 * badge (no box). "Register" creates the free shop account; the password is set from a link it
 * emails, which Gmail opens.
 */
export default {
  kind: "signup",
  id: "anchorbar-signup",
  name: "Anchor Bar",
  startUrl: "https://anchorbar.com/my-account/",
  allowedDomains: ["anchorbar.com"],
  category: "dining",
  emailed: { from: ["anchorbar.com"], link: "anchorbar.com" },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: "form.woocommerce-form-register", maxSteps: 2 });
  },
} satisfies SignupAdapter;
