import { magentoSignup } from "./families/magento";

/** Roberts Camera (cameras, lenses and photo gear, Indianapolis), on Magento without its reCAPTCHA module. */
export default { ...magentoSignup("robertscamera-signup", "Roberts Camera", "https://robertscamera.com/customer/account/create/"), category: "retail-electronics" };
