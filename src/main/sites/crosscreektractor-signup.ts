import { magentoSignup } from "./families/magento";

/** Cross Creek Tractor (new, used and aftermarket tractor parts, Cullman, Alabama), on Magento without its reCAPTCHA module. */
export default { ...magentoSignup("crosscreektractor-signup", "Cross Creek Tractor", "https://crosscreektractor.com/customer/account/create/"), category: "retail-tools" };
