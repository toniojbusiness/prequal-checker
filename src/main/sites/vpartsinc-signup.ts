import { magentoSignup } from "./families/magento";

/** Vintage Parts (OEM parts for cars, trucks, motorcycles, boats and equipment), on Magento without its reCAPTCHA module. */
export default { ...magentoSignup("vpartsinc-signup", "Vintage Parts", "https://www.vpartsinc.com/customer/account/create/"), category: "retail-tools" };
