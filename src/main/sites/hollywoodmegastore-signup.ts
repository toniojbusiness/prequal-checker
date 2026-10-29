import { magentoSignup } from "./families/magento";

/** Hollywood Mega Store (Hollywood souvenirs and gifts, Los Angeles), on Magento without its reCAPTCHA module, set to confirm accounts by an emailed link. */
export default { ...magentoSignup("hollywoodmegastore-signup", "Hollywood Mega Store", "https://www.hollywoodmegastore.com/customer/account/create/", { confirmLink: true }), category: "retail-general" };
