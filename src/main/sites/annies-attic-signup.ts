import { closeOfferPopup } from "../adapters/kit/overlays";
import { magentoSignup } from "./families/magento";

/** Annie's Attic (crafts), on Magento: Attentive's offer pop-up, over its OneTrust banner, is closed first. */
export default magentoSignup("annies-attic-signup", "Annie's Attic", "https://www.anniesattic.com/customer/account/create/", { prepare: async (ctx) => void (await closeOfferPopup(ctx)) });
