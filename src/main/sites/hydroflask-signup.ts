import { magentoSignup } from "./families/magento";

/** Hydro Flask (drinkware), on Magento: its create button reads "Sign Up"; its optional birth date is filled. */
export default { ...magentoSignup("hydroflask-signup", "Hydro Flask", "https://www.hydroflask.com/customer/account/create/", { submit: /^sign up$/i }), category: "retail-home" };
