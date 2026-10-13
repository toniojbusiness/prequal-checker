import { closeOfferPopup } from "../adapters/kit/overlays";
import { magentoSignup } from "./families/magento";

/** Cherrybrook (pet grooming and show supplies), on Magento: Attentive's offer pop-up, over its OneTrust banner, is closed first. */
export default { ...magentoSignup("cherrybrook-signup", "Cherrybrook", "https://www.cherrybrook.com/customer/account/create/", { prepare: async (ctx) => void (await closeOfferPopup(ctx)) }), category: "pets" };
