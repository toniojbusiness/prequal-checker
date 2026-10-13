import { closeKlaviyoPopup } from "../adapters/kit/popups";
import { closeOfferPopup } from "../adapters/kit/overlays";
import { magentoSignup } from "./families/magento";

/** ALPS Mountaineering (tents, packs and camp furniture), on Magento (no reCAPTCHA in its page): its offer pop-up is closed first. */
export default {
  ...magentoSignup("alpsmountaineering-signup", "ALPS Mountaineering", "https://alpsmountaineering.com/customer/account/create/", {
    prepare: async (ctx) => {
      await closeKlaviyoPopup(ctx, 5000);
      await closeOfferPopup(ctx, 3000);
    },
  }),
  category: "retail-sports",
};
