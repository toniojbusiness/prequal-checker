import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Organized Living's shop (shop.organizedliving.com, on BigCommerce; the main site only links
 * "Shop Now" to it) has a "New Account" page: email, password twice, first name (up to 15
 * characters) and last name, a country (United States already chosen), ZIP, city, state, address
 * lines, an optional company name and a phone, all required but the second address line and the
 * company, ending in "Create Account". The scan is kept to the form, away from the footer's
 * newsletter email box.
 */
export default {
  kind: "signup",
  id: "organizedliving-signup",
  name: "Organized Living",
  startUrl: "https://shop.organizedliving.com/login.php?action=create_account",
  allowedDomains: ["organizedliving.com"],
  fill: (ctx) => fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: "form[data-create-account-form]", maxSteps: 2 }),
} satisfies SignupAdapter;
