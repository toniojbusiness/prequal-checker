import { magentoSignup } from "./families/magento";

/** Edwards Virginia Smokehouse (country hams and smoked meats), on Magento: its cookie bar is answered "Deny". */
export default { ...magentoSignup("edwardsvaham-signup", "Edwards Virginia Smokehouse", "https://www.edwardsvaham.com/customer/account/create/", { cookies: { reject: /^deny$/i } }), category: "retail-food" };
