import { magentoSignup } from "./families/magento";

/** USA Kilts (kilts and Celtic wear, Spring City, Pennsylvania), on Magento without its reCAPTCHA module: its form adds an optional date of birth and gender. */
export default { ...magentoSignup("usakilts-signup", "USA Kilts", "https://www.usakilts.com/customer/account/create/"), category: "retail-apparel" };
