import { magentoSignup } from "./families/magento";

/** LaCrosse Footwear, on Magento: "Sign Up" creates the account. */
export default magentoSignup("lacrosse-signup", "LaCrosse Footwear", "https://www.lacrossefootwear.com/customer/account/create/", { submit: /^sign up$/i });
