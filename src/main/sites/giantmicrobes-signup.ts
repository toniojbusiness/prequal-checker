import { closeKlaviyoPopup } from "../adapters/kit/popups";
import { magentoSignup } from "./families/magento";

/** GIANTmicrobes, on Magento: its Klaviyo "VIP club" email and text offer pop-up is closed. */
export default magentoSignup("giantmicrobes-signup", "GIANTmicrobes", "https://www.giantmicrobes.com/us/customer/account/create/", {
  prepare: async (ctx) => void (await closeKlaviyoPopup(ctx, 8000)),
});
