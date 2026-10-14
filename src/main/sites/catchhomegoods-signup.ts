import { magentoSignup } from "./families/magento";

/** Catch Home Goods (home goods and decor, Irvine, California), on Magento without its reCAPTCHA module. */
export default { ...magentoSignup("catchhomegoods-signup", "Catch Home Goods", "https://www.catchhomegoods.com/customer/account/create/"), category: "retail-home" };
