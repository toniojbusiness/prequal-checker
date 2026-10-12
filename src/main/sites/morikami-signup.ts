import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Morikami Museum and Japanese Gardens, on WooCommerce: its My account page has the log-in form
 * (never filled) beside the Register form, which takes the email and a mailing-list box (unticked).
 * "Register" creates the free store account; the password is set from a link it emails, which Gmail
 * opens.
 */
export default {
  kind: "signup",
  id: "morikami-signup",
  name: "Morikami Museum and Japanese Gardens",
  startUrl: "https://morikami.org/my-account/",
  allowedDomains: ["morikami.org"],
  category: "entertainment",
  emailed: { from: ["morikami.org"], link: "morikami.org" },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: "form.woocommerce-form-register", maxSteps: 2 });
  },
} satisfies SignupAdapter;
