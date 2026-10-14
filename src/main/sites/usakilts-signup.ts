import { magentoSignup } from "./families/magento";

/** USA Kilts (kilts and Celtic wear, Spring City, Pennsylvania), on Magento without its reCAPTCHA module, set to confirm accounts by an emailed link: its form adds an optional date of birth and gender. */
export default { ...magentoSignup("usakilts-signup", "USA Kilts", "https://www.usakilts.com/customer/account/create/", { confirmLink: true }), category: "retail-apparel" };
