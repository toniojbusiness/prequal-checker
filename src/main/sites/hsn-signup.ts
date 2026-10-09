import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { closeOfferPopup } from "../adapters/kit/overlays";

/**
 * HSN's "Create your Account" page (/account/create) is one form: first and last name, the
 * email twice and a password twice, ending in "Create Account", which posts the form and
 * creates the account. There is no terms box: the page says "By creating my account, I agree to
 * HSN's General Terms of Use ... including receipt of HSN special email offers and information",
 * so the account comes with HSN's promotional email and no box to decline it on the page. The
 * run unticks only optional marketing boxes, so this is unchanged. The button runs an invisible
 * reCAPTCHA, which can raise a challenge for the user. The footer's email sign-up is left out of
 * the scan, and the text-offers pop-up that covers the page is closed.
 *
 * QVC, also QVC Group, has its own accounts (qvc-signup.ts): HSN's are separate.
 */
export default {
  kind: "signup",
  id: "hsn-signup",
  name: "HSN",
  startUrl: "https://www.hsn.com/account/create",
  allowedDomains: ["hsn.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor("#create-account-form #password", 30_000);
    await closeOfferPopup(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form: "#create-account-form",
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
