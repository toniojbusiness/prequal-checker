import { magentoSignup } from "./families/magento";

/** FlowerShopping.com (flower delivery), on Magento: its create form, whose button reads "Register", also asks the address; its birth date, company, phone and newsletter box are left. */
export default { ...magentoSignup("flowershopping-signup", "FlowerShopping.com", "https://www.flowershopping.com/customer/account/create/", { submit: /^register$/i }), category: "retail-home" };
