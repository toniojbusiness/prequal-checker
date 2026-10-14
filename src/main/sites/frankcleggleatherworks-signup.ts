import { magentoSignup } from "./families/magento";

/** Frank Clegg Leatherworks (handmade leather bags), on Magento without reCAPTCHA: its newsletter box is left unticked. */
export default { ...magentoSignup("frankcleggleatherworks-signup", "Frank Clegg Leatherworks", "https://frankcleggleatherworks.com/customer/account/create/"), category: "retail-apparel" };
