import { magentoSignup } from "./families/magento";

/** Baker Creek Heirloom Seeds, on Magento: its create form at /customer/account/create/. */
export default { ...magentoSignup("rareseeds-signup", "Baker Creek Heirloom Seeds", "https://www.rareseeds.com/customer/account/create/"), category: "retail-home" };
