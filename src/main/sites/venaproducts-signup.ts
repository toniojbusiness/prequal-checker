import { magentoSignup } from "./families/magento";

/** Vena (phone cases and accessories), on Magento (no reCAPTCHA in its page): its form adds an optional middle name. */
export default { ...magentoSignup("venaproducts-signup", "Vena", "https://venaproducts.com/customer/account/create/"), category: "retail-electronics" };
