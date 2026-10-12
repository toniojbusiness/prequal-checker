import { magentoSignup } from "./families/magento";

/** National Farm Toy Museum's store, on Magento: the plain create form, under an invisible reCAPTCHA (no box). */
export default { ...magentoSignup("nationalfarmtoymuseum-signup", "National Farm Toy Museum", "https://www.nationalfarmtoymuseum.com/customer/account/create/"), category: "entertainment" };
