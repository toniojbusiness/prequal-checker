import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Van Leeuwen Ice Cream, on WooCommerce: its My Account page has the log-in form (never filled)
 * beside the register form, which takes the email and a newsletter box (unticked). "Register"
 * creates the free shop account; the password is set from a link it emails, which Gmail opens.
 */
export default {
  kind: "signup",
  id: "vanleeuwen-signup",
  name: "Van Leeuwen Ice Cream",
  startUrl: "https://vanleeuwenicecream.com/my-account/",
  allowedDomains: ["vanleeuwenicecream.com"],
  category: "dining",
  emailed: { from: ["vanleeuwenicecream.com"], link: "vanleeuwenicecream.com" },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: "form.woocommerce-form-register", maxSteps: 2 });
  },
} satisfies SignupAdapter;
