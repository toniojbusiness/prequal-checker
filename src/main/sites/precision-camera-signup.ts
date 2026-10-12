import { clickIfShown } from "../adapters/kit/popups";
import type { SignupAdapter } from "../adapters/types";
import { bigcommerceSignup } from "./families/bigcommerce";

const store = bigcommerceSignup("precision-camera-signup", "Precision Camera & Video", "precision-camera.com");

/**
 * Precision Camera & Video runs a BigCommerce store (precision-camera.com). Its Cookiebot dialog
 * covers the form until answered: "Deny" keeps the optional cookies off.
 */
export default {
  ...store,
  async fill(ctx) {
    await clickIfShown(ctx.cdp, "#CybotCookiebotDialogBodyButtonDecline", 8000);
    return store.fill(ctx);
  },
} satisfies SignupAdapter;
