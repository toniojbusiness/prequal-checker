import { magentoSignup } from "./families/magento";

/** Fran's Chocolates (Seattle), on Magento: its newsletter box is left unticked. */
export default { ...magentoSignup("frans-signup", "Fran's Chocolates", "https://frans.com/customer/account/create/"), category: "retail-food" };
