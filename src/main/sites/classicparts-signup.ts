import { magentoSignup } from "./families/magento";

/** Classic Parts of America (classic Chevy and GMC truck and car restoration parts), on Magento without its reCAPTCHA module. */
export default { ...magentoSignup("classicparts-signup", "Classic Parts of America", "https://classicparts.com/customer/account/create/"), category: "retail-tools" };
