import { closeOfferPopup } from "../adapters/kit/overlays";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { BIGCOMMERCE_QUESTIONS } from "./families/bigcommerce";

/**
 * Realtree (camouflage and outdoor gear), on BigCommerce: its create form (email, the password
 * twice, name, phone and address) under an email-offer pop-up, which is closed; "Create an Account"
 * makes the account.
 */
export default {
  kind: "signup",
  id: "realtree-signup",
  name: "Realtree",
  startUrl: "https://realtree.com/login.php?action=create_account",
  allowedDomains: ["realtree.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = 'form[action*="save_new_account"]';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    await closeOfferPopup(ctx, 3000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, questions: BIGCOMMERCE_QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
