import { closeKlaviyoPopup } from "../adapters/kit/popups";
import { magentoSignup } from "./families/magento";

/** Kershaw knives (KAI USA), on Magento: its Klaviyo discount pop-up is closed, and "Create New Account" creates the account. */
export default magentoSignup("kershaw-signup", "Kershaw", "https://kershaw.kaiusa.com/customer/account/create/", {
  submit: /^create new account$/i,
  prepare: async (ctx) => void (await closeKlaviyoPopup(ctx, 8000)),
});
