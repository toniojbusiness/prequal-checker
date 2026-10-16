import { magentoSignup } from "./families/magento";

/** Capitol Drugs / PowerZone (an independent pharmacy and vitamin store, West Hollywood; its online shop), on Magento: its newsletter box is left unticked; no prescription is asked. */
export default { ...magentoSignup("capitol-drugs-signup", "Capitol Drugs / PowerZone", "https://capitoldrugs.com/customer/account/create/"), category: "pharmacy" };
