import { magentoSignup } from "./families/magento";

/** All USA Clothing (American-made clothing), on Magento: its create page's newsletter box is left unticked. */
export default { ...magentoSignup("allusaclothing-signup", "All USA Clothing", "https://allusaclothing.com/customer/account/create/"), category: "retail-apparel" };
