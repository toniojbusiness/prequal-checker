import { magentoSignup } from "./families/magento";

/** WowAfrican (human-hair wigs), on Magento without reCAPTCHA: its create form reads "Register". */
export default { ...magentoSignup("wowafrican-signup", "WowAfrican", "https://www.wowafrican.com/customer/account/create/", { submit: /^register$/i }), category: "retail-beauty" };
