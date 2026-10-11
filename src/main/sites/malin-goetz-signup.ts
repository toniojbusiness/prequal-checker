import { magentoSignup } from "./families/magento";

/** MALIN+GOETZ, on Magento: "sign up" creates the account. */
export default magentoSignup("malin-goetz-signup", "MALIN+GOETZ", "https://www.malinandgoetz.com/customer/account/create/", { submit: /^sign up$/i });
