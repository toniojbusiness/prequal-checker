import { magentoSignup } from "./families/magento";

/** Pool Supply (doheny.com), on Magento: its create form is `form#accountcreate`, with reCAPTCHA v3, which asks nothing. */
export default { ...magentoSignup("pool-supply-signup", "Pool Supply (Doheny's)", "https://www.doheny.com/customer/account/create/"), category: "retail-home" };
