import { magentoSignup } from "./families/magento";

/** Joe's Beauty (beauty and hair-care supply, Miami), on Magento: its newsletter box is left unticked. */
export default { ...magentoSignup("joes-beauty-signup", "Joe's Beauty", "https://joesbeauty.com/customer/account/create/"), category: "retail-beauty" };
