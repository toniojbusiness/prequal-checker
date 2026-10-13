import { magentoSignup } from "./families/magento";

/** DeBragga (butcher, ships from New York), on Magento: its newsletter and remote-shopping-assistance boxes are left unticked. */
export default { ...magentoSignup("debragga-signup", "DeBragga", "https://www.debragga.com/customer/account/create/"), category: "retail-food" };
