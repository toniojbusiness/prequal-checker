import { magentoSignup } from "./families/magento";

/** Cross Creek Tractor (new, used and aftermarket tractor parts, Cullman, Alabama), on Magento without its reCAPTCHA module, set to confirm accounts by an emailed link. */
export default { ...magentoSignup("crosscreektractor-signup", "Cross Creek Tractor", "https://crosscreektractor.com/customer/account/create/", { confirmLink: true }), category: "retail-tools" };
