import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickIfShown } from "../adapters/kit/popups";

/**
 * QVC's "Create a QVC Account" page is one form: the email, a password twice, and the billing
 * address (a title, first and last name, street, city, state, ZIP, an optional phone "in case we
 * need to contact you about your order", and the country), ending in "Continue", which posts
 * the form and creates the account. The title starts as "Ms." and is left as it is. The street
 * box suggests addresses as it is typed (Loqate). The second address line only shows once its
 * "Apt, suite, floor, etc. (optional)" button is clicked, done when the profile has one.
 * "Billing and Shipping Addresses are the same." starts ticked and is left as it is, which keeps
 * the shipping address hidden. The page says "By proceeding, you agree to QVC's General Terms of
 * Use": there is no terms box, and no marketing box. Where QVC would standardize the address,
 * the first "Continue" shows its suggestion instead of creating the account, for the user to
 * answer. A known email gets "Sorry, an account already exists with this email address".
 *
 * HSN, also QVC Group, has its own accounts on its own create page (hsn-signup.ts): nothing on
 * either site signs in with the other's account.
 */
export default {
  kind: "signup",
  id: "qvc-signup",
  name: "QVC",
  startUrl: "https://www.qvc.com/myaccount/create-account.html",
  allowedDomains: ["qvc.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    await cdp.waitFor("form.createAccountForm #newPW", 30_000);
    if (ctx.profile.addressLine2) await clickIfShown(cdp, ".billingInfoForm .btnAddrExtension", 2000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^continue$/i,
      signUp: true,
      form: "form.createAccountForm",
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
