import { magentoSignup } from "./families/magento";

/** AERIN (home decor, fashion and beauty), on Magento without reCAPTCHA: its sign-up box is left unticked. */
export default { ...magentoSignup("aerin-signup", "AERIN", "https://www.aerin.com/customer/account/create/"), category: "retail-home" };
