import { magentoSignup } from "./families/magento";

/** 4 Wheel Parts, on Magento: its form adds an optional phone and a required terms box, and "Register" creates the account. */
export default magentoSignup("4wheelparts-signup", "4 Wheel Parts", "https://www.4wheelparts.com/customer/account/create/", { submit: /^register$/i });
