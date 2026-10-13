import { magentoSignup } from "./families/magento";

/** Cherrybrook (pet grooming and show supplies), on Magento. */
export default { ...magentoSignup("cherrybrook-signup", "Cherrybrook", "https://www.cherrybrook.com/customer/account/create/"), category: "pets" };
