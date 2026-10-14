import { magentoSignup } from "./families/magento";

/** Hollywood Mega Store (Hollywood souvenirs and gifts, Los Angeles), on Magento without its reCAPTCHA module. */
export default { ...magentoSignup("hollywoodmegastore-signup", "Hollywood Mega Store", "https://www.hollywoodmegastore.com/customer/account/create/"), category: "retail-general" };
