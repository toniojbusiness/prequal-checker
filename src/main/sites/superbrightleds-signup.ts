import { magentoSignup } from "./families/magento";

/** Super Bright LEDs, on Magento: its create form at /customer/account/create/. */
export default { ...magentoSignup("superbrightleds-signup", "Super Bright LEDs", "https://www.superbrightleds.com/customer/account/create/"), category: "retail-home" };
