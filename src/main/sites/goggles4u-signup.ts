import { magentoSignup } from "./families/magento";

/**
 * Goggles4u (eyeglasses), on Magento: the plain create form, with an invisible reCAPTCHA (no box).
 */
export default { ...magentoSignup("goggles4u-signup", "Goggles4u", "https://www.goggles4u.com/customer/account/create/"), category: "vision" };
