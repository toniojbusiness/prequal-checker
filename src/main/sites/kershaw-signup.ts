import { magentoSignup } from "./families/magento";

/** Kershaw knives (KAI USA), on Magento: "Create New Account" creates the account. */
export default magentoSignup("kershaw-signup", "Kershaw", "https://kershaw.kaiusa.com/customer/account/create/", { submit: /^create new account$/i });
