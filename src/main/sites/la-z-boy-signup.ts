import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * La-Z-Boy's create-account page is one form: first and last name, an optional phone, email,
 * password twice and a ZIP code (US or Canadian), ending in "CREATE ACCOUNT", whose click agrees
 * to the Terms & Conditions. The password must have 8 or more characters with an uppercase and a
 * lowercase letter and a number; the page also asks for no more than 15 and none of &, % or *.
 * "Sign me up for promotional emails" comes ticked and is unticked; "promotional texts" starts
 * unticked and is left so (ticking it would make the phone required). The scan is kept to the
 * form, away from the footer's ZIP and email newsletter box and the share-cart panel's copy of
 * the emails box.
 */
export default {
  kind: "signup",
  id: "la-z-boy-signup",
  name: "La-Z-Boy",
  startUrl: "https://www.la-z-boy.com/account/register.jsp",
  allowedDomains: ["la-z-boy.com"],
  fill: (ctx) => fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: "form#registerUser", maxSteps: 2 }),
} satisfies SignupAdapter;
