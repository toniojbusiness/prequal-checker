import { magentoSignup } from "./families/magento";

/** Tieks by Gavrieli (ballet flats), on Magento without reCAPTCHA: its create form reads "Create Account". */
export default { ...magentoSignup("tieks-signup", "Tieks by Gavrieli", "https://tieks.com/customer/account/create/"), category: "retail-apparel" };
