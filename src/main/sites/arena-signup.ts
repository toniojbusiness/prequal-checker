import { magentoSignup } from "./families/magento";

/** arena (swimwear), on Magento: it emails a link that confirms the account ("Confirm your registration"), which Gmail opens. */
export default magentoSignup("arena-signup", "arena", "https://www.arenasport.com/en_us/customer/account/create/", { confirmLink: true });
