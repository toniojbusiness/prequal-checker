import { magentoSignup } from "./families/magento";

/** QuickJack (portable car lifts), on Magento (no reCAPTCHA module): its create button reads "Create Account". */
export default { ...magentoSignup("quickjack-signup", "QuickJack", "https://www.quickjack.com/customer/account/create/"), category: "retail-tools" };
