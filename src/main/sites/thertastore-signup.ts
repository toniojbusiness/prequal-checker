import { magentoSignup } from "./families/magento";

/** The RTA Store (kitchen cabinets and vanities), on Magento (no reCAPTCHA module in its page). */
export default { ...magentoSignup("thertastore-signup", "The RTA Store", "https://www.thertastore.com/customer/account/create/"), category: "retail-home" };
